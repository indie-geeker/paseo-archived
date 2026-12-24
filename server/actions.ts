import path from "node:path";
import { execCommand, type PluginHandlerContext } from "@getpaseo/plugin/server";
import type {
  DeletePreviewOutput,
  ExecuteCleanupOutput,
  InventorySnapshot,
  ProviderFileItem,
} from "../shared/contracts";
import { resolvePaseoCli, safeRemovePath } from "./paths";
import { readAgentTimelineSamples, vacuumPaseoDb } from "./sqlite";

export interface CleanupPlanInput {
  agentIds: string[];
  workspaceIdsToArchive: string[];
  forceArchiveWorkspaces?: boolean;
  includeProviderFiles: boolean;
  deleteMode: "trash" | "permanent";
  excludeAgentId?: string;
}

export function buildDeletePreview(
  input: CleanupPlanInput,
  snapshot: InventorySnapshot,
): DeletePreviewOutput {
  const agentMap = new Map(snapshot.agents.map((a) => [a.id, a]));
  const workspaceMap = new Map(snapshot.workspaces.map((w) => [w.workspaceId, w]));

  const deletableAgents: DeletePreviewOutput["deletableAgents"] = [];
  const skippedAgents: DeletePreviewOutput["skippedAgents"] = [];
  const providerPathMap = new Map<string, ProviderFileItem>();

  const uniqueAgentIds = Array.from(new Set(input.agentIds));
  let estimatedPaseoBytes = 0;

  for (const id of uniqueAgentIds) {
    const agent = agentMap.get(id);
    if (!agent) {
      skippedAgents.push({ id, title: id, reason: "Agent not found on disk" });
      continue;
    }
    if (input.excludeAgentId && agent.id === input.excludeAgentId) {
      skippedAgents.push({
        id: agent.id,
        title: agent.title,
        reason: "Current active session cannot be deleted",
      });
      continue;
    }
    if (agent.isRunning) {
      skippedAgents.push({
        id: agent.id,
        title: agent.title,
        reason: "Running agent — stop it before deleting",
      });
      continue;
    }
    const agentBytes = agent.jsonSizeBytes + agent.timelineEstimatedBytes;
    estimatedPaseoBytes += agentBytes;
    deletableAgents.push({
      id: agent.id,
      title: agent.title,
      provider: agent.provider,
      workspaceName: agent.workspaceName,
      jsonPath: agent.jsonPath,
      estimatedBytes: agentBytes,
      providerFiles: agent.providerFiles,
    });
    if (input.includeProviderFiles) {
      for (const pf of agent.providerFiles) {
        providerPathMap.set(pf.path, pf);
      }
    }
  }

  const workspacesToArchive: DeletePreviewOutput["workspacesToArchive"] = [];
  const uniqueWsIds = new Set(input.workspaceIdsToArchive);
  for (const wid of uniqueWsIds) {
    const ws = workspaceMap.get(wid);
    if (!ws || ws.isArchived) continue;
    const warnings: string[] = [];
    if (ws.runningAgentCount > 0) {
      warnings.push(`${ws.runningAgentCount} running agent(s) in workspace`);
    }
    if (ws.isPaseoOwnedWorktree) {
      warnings.push("Paseo-owned Git worktree will be disposed when archived");
    }
    workspacesToArchive.push({
      workspaceId: ws.workspaceId,
      title: ws.title,
      isPaseoOwnedWorktree: ws.isPaseoOwnedWorktree,
      warnings,
    });
  }

  // Detect unarchived parent workspaces that will become empty (0 active agents left) after this deletion
  const deletingIdSet = new Set(deletableAgents.map((a) => a.id));
  const candidateParentWsIds = new Set<string>();
  for (const a of deletableAgents) {
    const fullAgent = agentMap.get(a.id);
    if (fullAgent?.workspaceId && !uniqueWsIds.has(fullAgent.workspaceId)) {
      candidateParentWsIds.add(fullAgent.workspaceId);
    }
  }
  const orphanedParentWorkspaces: DeletePreviewOutput["orphanedParentWorkspaces"] = [];
  for (const wid of candidateParentWsIds) {
    const ws = workspaceMap.get(wid);
    if (!ws || ws.isArchived || ws.displayName === ".paseo-chat") continue;
    const remainingActiveAgents = ws.agents.filter(
      (a) => !a.isArchived && !deletingIdSet.has(a.id),
    ).length;
    if (remainingActiveAgents === 0) {
      const warnings: string[] = [];
      if (ws.isPaseoOwnedWorktree) {
        warnings.push("Paseo-owned Git worktree will be disposed when archived");
      }
      orphanedParentWorkspaces.push({
        workspaceId: ws.workspaceId,
        title: ws.title,
        isPaseoOwnedWorktree: ws.isPaseoOwnedWorktree,
        warnings,
      });
    }
  }

  const providerPaths = Array.from(providerPathMap.values());
  const estimatedProviderBytes = providerPaths.reduce((acc, f) => acc + f.sizeBytes, 0);

  return {
    deletableAgents,
    skippedAgents,
    workspacesToArchive,
    orphanedParentWorkspaces,
    providerPaths,
    estimatedPaseoBytes,
    estimatedProviderBytes,
    deleteMode: input.deleteMode,
  };
}

export async function executeCleanupPlan(
  input: CleanupPlanInput,
  snapshot: InventorySnapshot,
  paseo: PluginHandlerContext["paseo"],
): Promise<ExecuteCleanupOutput> {
  const preview = buildDeletePreview(input, snapshot);
  const paseoCli = resolvePaseoCli();
  if (!paseoCli && preview.deletableAgents.length > 0) {
    throw new Error("Paseo CLI binary not found; cannot hard-delete agents");
  }

  const deletedAgentIds: string[] = [];
  const failedAgents: ExecuteCleanupOutput["failedAgents"] = [];
  const archivedWorkspaceIds: string[] = [];
  const failedWorkspaces: ExecuteCleanupOutput["failedWorkspaces"] = [];
  const cleanedProviderPaths: string[] = [];
  const failedProviderPaths: ExecuteCleanupOutput["failedProviderPaths"] = [];
  let reclaimedBytesEstimate = 0;

  for (const agent of preview.deletableAgents) {
    try {
      await execCommand(
        paseoCli as string,
        ["--home", snapshot.paseoHome, "delete", agent.id, "--json"],
        { timeout: 25_000 },
      );
      deletedAgentIds.push(agent.id);
      reclaimedBytesEstimate += agent.estimatedBytes;

      if (input.includeProviderFiles) {
        for (const pf of agent.providerFiles) {
          try {
            const removed = await safeRemovePath(pf.path, input.deleteMode, snapshot.paseoHome);
            cleanedProviderPaths.push(pf.path);
            reclaimedBytesEstimate += removed.reclaimedBytes;
          } catch (err) {
            failedProviderPaths.push({
              path: pf.path,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
    } catch (err) {
      failedAgents.push({
        id: agent.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (const ws of preview.workspacesToArchive) {
    try {
      const result = await paseo.workspaces.archive(ws.workspaceId, {
        force: Boolean(input.forceArchiveWorkspaces),
      });
      if (result.archivedAt) {
        archivedWorkspaceIds.push(ws.workspaceId);
      } else {
        const warningTexts = (result.warnings ?? []).map((w) => w.message || w.code || "Warning");
        failedWorkspaces.push({
          workspaceId: ws.workspaceId,
          error: result.error || "Archive blocked by warnings",
          warnings: warningTexts,
        });
      }
    } catch (err) {
      failedWorkspaces.push({
        workspaceId: ws.workspaceId,
        error: err instanceof Error ? err.message : String(err),
        warnings: [],
      });
    }
  }

  return {
    deletedAgentIds,
    failedAgents,
    archivedWorkspaceIds,
    failedWorkspaces,
    cleanedProviderPaths,
    failedProviderPaths,
    reclaimedBytesEstimate,
  };
}

export async function archiveSingleAgent(
  agentId: string,
  paseo: PluginHandlerContext["paseo"],
): Promise<{ agentId: string; archivedAt: string }> {
  const res = await paseo.agents.ref(agentId).archive();
  return { agentId, archivedAt: res.archivedAt };
}

export async function cleanOrphanArtifactFiles(
  pathsToClean: readonly string[],
  deleteMode: "trash" | "permanent",
  paseoHome: string,
): Promise<{
  cleanedPaths: string[];
  failed: Array<{ path: string; error: string }>;
  reclaimedBytes: number;
}> {
  const cleanedPaths: string[] = [];
  const failed: Array<{ path: string; error: string }> = [];
  let reclaimedBytes = 0;

  for (const filePath of Array.from(new Set(pathsToClean))) {
    try {
      const removed = await safeRemovePath(filePath, deleteMode, paseoHome);
      cleanedPaths.push(filePath);
      reclaimedBytes += removed.reclaimedBytes;
    } catch (err) {
      failed.push({
        path: filePath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { cleanedPaths, failed, reclaimedBytes };
}

export async function runDatabaseVacuum(
  removeOrphanScopes: boolean,
  snapshot: InventorySnapshot,
) {
  const dbPath = path.join(snapshot.paseoHome, "paseo.db");
  const scopesToClean = removeOrphanScopes ? snapshot.orphanScopeIds : [];
  return vacuumPaseoDb(dbPath, scopesToClean);
}

export async function getAgentPreviewSamples(
  paseoHome: string,
  agentId: string,
  limit: number,
) {
  const dbPath = path.join(paseoHome, "paseo.db");
  const result = await readAgentTimelineSamples(dbPath, agentId, limit);
  return {
    agentId,
    totalRows: result.totalRows,
    samples: result.samples,
  };
}
