import { existsSync, type Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type {
  AgentRecord,
  DiskBucket,
  InventorySnapshot,
  OrphanFileItem,
  SidebarSummary,
  VaultSettings,
  WorkspaceRecord,
} from "../shared/contracts";
import { computePathStats, resolvePaseoCli, resolvePaseoHome } from "./paths";
import {
  buildProviderSessionIndex,
  resolveProviderSessionFiles,
  type RawAgentPersistence,
} from "./providers";
import { readSqliteSnapshot } from "./sqlite";

interface RawProjectRecord {
  projectId?: string;
  id?: string;
  name?: string;
  customName?: string | null;
  displayName?: string;
  rootPath?: string;
  path?: string;
}

interface RawWorkspaceRecord {
  workspaceId: string;
  projectId?: string | null;
  cwd?: string;
  kind?: string;
  displayName?: string;
  title?: string | null;
  branch?: string | null;
  isPaseoOwnedWorktree?: boolean;
  isPaseoOwnedDirectory?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
  archivedAt?: string | null;
  background?: boolean;
}

interface RawAgentFileRecord {
  id: string;
  provider?: string;
  cwd?: string;
  workspaceId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  lastActivityAt?: string | null;
  title?: string | null;
  lastStatus?: string | null;
  archivedAt?: string | null;
  config?: { model?: string | null };
  runtimeInfo?: { model?: string | null; sessionId?: string | null };
  persistence?: RawAgentPersistence | null;
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const content = await fs.readFile(filePath, "utf8");
    return JSON.parse(content) as T;
  } catch {
    return fallback;
  }
}

async function fetchLiveAgentStatuses(
  paseo: PluginHandlerContext["paseo"],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const result = await paseo.agents.list({
      includeBackground: true,
    });
    for (const entry of result.entries) {
      map.set(entry.agent.id, entry.agent.status);
    }
  } catch {
    // Fallback to agent JSON lastStatus if daemon list call fails
  }
  return map;
}

async function scanDiskBuckets(paseoHome: string): Promise<{
  buckets: DiskBucket[];
  paseoDbBytes: number;
  paseoDbWalBytes: number;
  totalPaseoDataBytes: number;
}> {
  const definitions: Array<{
    id: string;
    label: string;
    rel: string;
    category: DiskBucket["category"];
  }> = [
    { id: "paseo.db", label: "paseo.db (Timelines)", rel: "paseo.db", category: "database" },
    { id: "paseo.db-wal", label: "paseo.db-wal (WAL)", rel: "paseo.db-wal", category: "database" },
    { id: "agents", label: "agents/ (Metadata)", rel: "agents", category: "agents" },
    {
      id: "paseo-attachments",
      label: "paseo-attachments/",
      rel: "paseo-attachments",
      category: "attachments",
    },
    {
      id: "desktop-attachments",
      label: "desktop-attachments/",
      rel: "desktop-attachments",
      category: "attachments",
    },
    { id: "uploads", label: "uploads/", rel: "uploads", category: "attachments" },
    { id: "creations", label: "creations/", rel: "creations", category: "metadata" },
    {
      id: "agent-requests",
      label: "agent-requests/",
      rel: "agent-requests",
      category: "metadata",
    },
    { id: "projects", label: "projects/", rel: "projects", category: "metadata" },
    { id: "daemon.log", label: "daemon.log", rel: "daemon.log", category: "logs" },
  ];

  const buckets: DiskBucket[] = [];
  let paseoDbBytes = 0;
  let paseoDbWalBytes = 0;
  let totalPaseoDataBytes = 0;

  for (const def of definitions) {
    const full = path.join(paseoHome, def.rel);
    const stats = await computePathStats(full);
    if (!stats) continue;
    if (def.id === "paseo.db") paseoDbBytes = stats.sizeBytes;
    if (def.id === "paseo.db-wal") paseoDbWalBytes = stats.sizeBytes;
    totalPaseoDataBytes += stats.sizeBytes;
    buckets.push({
      id: def.id,
      label: def.label,
      path: full,
      sizeBytes: stats.sizeBytes,
      fileCount: stats.fileCount,
      category: def.category,
    });
  }

  // Also aggregate rotated daemon logs (YYYYMMDD-...-daemon.log)
  try {
    const topEntries = await fs.readdir(paseoHome, { withFileTypes: true });
    let rotatedSize = 0;
    let rotatedCount = 0;
    for (const entry of topEntries) {
      if (entry.isFile() && entry.name.endsWith("-daemon.log")) {
        const st = await fs.lstat(path.join(paseoHome, entry.name));
        rotatedSize += st.size;
        rotatedCount += 1;
      }
    }
    if (rotatedCount > 0) {
      totalPaseoDataBytes += rotatedSize;
      buckets.push({
        id: "rotated-logs",
        label: `Rotated daemon logs (${rotatedCount})`,
        path: paseoHome,
        sizeBytes: rotatedSize,
        fileCount: rotatedCount,
        category: "logs",
      });
    }
  } catch {
    // ignore
  }

  buckets.sort((a, b) => b.sizeBytes - a.sizeBytes);
  return { buckets, paseoDbBytes, paseoDbWalBytes, totalPaseoDataBytes };
}

async function scanOrphanFiles(
  paseoHome: string,
  referencedTokens: Set<string>,
  graceHours: number,
): Promise<OrphanFileItem[]> {
  const cutoffMs = Date.now() - graceHours * 3_600_000;
  const targets: OrphanFileItem["bucket"][] = [
    "paseo-attachments",
    "desktop-attachments",
    "uploads",
    "creations",
    "agent-requests",
  ];
  const orphans: OrphanFileItem[] = [];

  for (const bucket of targets) {
    const dir = path.join(paseoHome, bucket);
    if (!existsSync(dir)) continue;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      let st;
      try {
        st = await fs.lstat(full);
      } catch {
        continue;
      }
      if (st.mtimeMs > cutoffMs) continue;

      const lowerName = entry.name.toLowerCase();
      const baseNoExt = lowerName.replace(/\.[^.]+$/, "");
      let isReferenced = referencedTokens.has(lowerName) || referencedTokens.has(baseNoExt);
      if (!isReferenced) {
        const uploadMatch = lowerName.match(/upload_[a-f0-9-]{8,64}/);
        const attMatch = lowerName.match(/att_msg_[a-z0-9_-]{6,80}/);
        const hashMatch = lowerName.match(/[a-f0-9]{64}/);
        if (
          (uploadMatch && referencedTokens.has(uploadMatch[0])) ||
          (attMatch && referencedTokens.has(attMatch[0])) ||
          (hashMatch && referencedTokens.has(hashMatch[0]))
        ) {
          isReferenced = true;
        }
      }
      if (isReferenced) continue;

      const stats = await computePathStats(full);
      if (!stats) continue;

      orphans.push({
        id: `${bucket}:${entry.name}`,
        bucket,
        path: full,
        name: entry.name,
        sizeBytes: stats.sizeBytes,
        modifiedAt: new Date(st.mtimeMs).toISOString(),
        kind: stats.kind,
      });
    }
  }

  orphans.sort((a, b) => b.sizeBytes - a.sizeBytes);
  return orphans;
}

export async function scanVaultInventory(
  paseo: PluginHandlerContext["paseo"],
  settings: VaultSettings,
  overrideHome?: string,
): Promise<InventorySnapshot> {
  const paseoHome = overrideHome ? path.resolve(overrideHome) : resolvePaseoHome();
  const dbPath = path.join(paseoHome, "paseo.db");

  const [
    rawProjects,
    rawWorkspaces,
    liveStatuses,
    sqliteSnap,
    providerIndex,
    diskResult,
  ] = await Promise.all([
    readJsonFile<RawProjectRecord[]>(path.join(paseoHome, "projects", "projects.json"), []),
    readJsonFile<RawWorkspaceRecord[]>(path.join(paseoHome, "projects", "workspaces.v2.json"), []),
    fetchLiveAgentStatuses(paseo),
    readSqliteSnapshot(dbPath),
    buildProviderSessionIndex(),
    scanDiskBuckets(paseoHome),
  ]);

  const projectMap = new Map<string, { id: string; name: string; rootPath: string | null }>();
  for (const p of Array.isArray(rawProjects) ? rawProjects : []) {
    const id = p.projectId ?? p.id;
    if (!id) continue;
    const rootPath = p.rootPath ?? p.path ?? null;
    const fallbackName = rootPath ? path.basename(rootPath) : id;
    const name = (p.customName || p.displayName || p.name || fallbackName).trim();
    projectMap.set(id, { id, name, rootPath });
  }

  const workspaceMetaMap = new Map<string, RawWorkspaceRecord>();
  for (const w of Array.isArray(rawWorkspaces) ? rawWorkspaces : []) {
    if (w?.workspaceId) {
      workspaceMetaMap.set(w.workspaceId, w);
    }
  }

  // Scan all agent json files under ~/.paseo/agents/<cwd-slug>/<agent-id>.json
  const agentsDir = path.join(paseoHome, "agents");
  const agents: AgentRecord[] = [];
  const providersSet = new Set<string>();
  const agentIdsPresent = new Set<string>();
  const agentReferencedTokens = new Set<string>(sqliteSnap.referencedTokens);

  if (existsSync(agentsDir)) {
    let dirEntries: Dirent[] = [];
    try {
      dirEntries = await fs.readdir(agentsDir, { withFileTypes: true });
    } catch {
      dirEntries = [];
    }
    for (const dirEntry of dirEntries) {
      if (!dirEntry.isDirectory()) continue;
      const subDir = path.join(agentsDir, dirEntry.name);
      let files;
      try {
        files = await fs.readdir(subDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const file of files) {
        if (!file.isFile() || !file.name.endsWith(".json")) continue;
        const jsonPath = path.join(subDir, file.name);
        let rawText: string;
        let statSize = 0;
        try {
          const [text, st] = await Promise.all([fs.readFile(jsonPath, "utf8"), fs.lstat(jsonPath)]);
          rawText = text;
          statSize = st.size;
        } catch {
          continue;
        }

        let parsed: RawAgentFileRecord;
        try {
          parsed = JSON.parse(rawText) as RawAgentFileRecord;
        } catch {
          continue;
        }
        if (!parsed?.id) continue;
        agentIdsPresent.add(parsed.id);
        agentReferencedTokens.add(parsed.id.toLowerCase());

        const provider = (parsed.provider || "unknown").toLowerCase();
        providersSet.add(provider);
        const wsMeta = parsed.workspaceId ? workspaceMetaMap.get(parsed.workspaceId) : undefined;
        const proj = wsMeta?.projectId ? projectMap.get(wsMeta.projectId) : undefined;
        const liveStatus = liveStatuses.get(parsed.id) ?? parsed.lastStatus ?? "closed";
        const isArchived = Boolean(parsed.archivedAt);
        const isRunning = !isArchived && (liveStatus === "running" || liveStatus === "initializing");

        const tlStats = sqliteSnap.statsByAgentId.get(parsed.id);
        const providerFilesRes = await resolveProviderSessionFiles(
          provider,
          parsed.persistence,
          parsed.runtimeInfo?.sessionId,
          providerIndex,
        );

        const wsName = wsMeta ? wsMeta.title || wsMeta.displayName || wsMeta.workspaceId : null;
        const title = (parsed.title || "").trim() || `Agent ${parsed.id.slice(0, 7)}`;

        agents.push({
          id: parsed.id,
          shortId: parsed.id.slice(0, 7),
          title,
          provider,
          model: parsed.runtimeInfo?.model ?? parsed.config?.model ?? null,
          status: liveStatus,
          workspaceId: parsed.workspaceId ?? null,
          workspaceName: wsName,
          workspaceArchived: Boolean(wsMeta?.archivedAt),
          projectId: wsMeta?.projectId ?? null,
          projectName: proj?.name ?? (parsed.cwd ? path.basename(parsed.cwd) : null),
          cwd: parsed.cwd ?? wsMeta?.cwd ?? "",
          createdAt: parsed.createdAt ?? null,
          updatedAt: parsed.updatedAt ?? null,
          lastActivityAt: parsed.lastActivityAt ?? parsed.updatedAt ?? parsed.createdAt ?? null,
          archivedAt: parsed.archivedAt ?? null,
          isArchived,
          isRunning,
          jsonPath,
          jsonSizeBytes: statSize,
          timelineRows: tlStats?.rowCount ?? 0,
          timelineEstimatedBytes: tlStats?.estimatedBytes ?? 0,
          providerSessionId: providerFilesRes.sessionId,
          providerFiles: providerFilesRes.files,
          providerTotalBytes: providerFilesRes.totalBytes,
        });
      }
    }
  }

  agents.sort((a, b) => {
    const tsA = Date.parse(a.lastActivityAt ?? a.updatedAt ?? a.createdAt ?? "") || 0;
    const tsB = Date.parse(b.lastActivityAt ?? b.updatedAt ?? b.createdAt ?? "") || 0;
    return tsB - tsA;
  });

  // Group agents by workspace
  const agentsByWorkspace = new Map<string, AgentRecord[]>();
  for (const agent of agents) {
    if (!agent.workspaceId) continue;
    const list = agentsByWorkspace.get(agent.workspaceId) ?? [];
    list.push(agent);
    agentsByWorkspace.set(agent.workspaceId, list);
  }

  const quietCutoffMs = Date.now() - settings.inactiveDaysThreshold * 86_400_000;
  const workspaces: WorkspaceRecord[] = [];
  for (const rawWs of Array.isArray(rawWorkspaces) ? rawWorkspaces : []) {
    if (!rawWs?.workspaceId) continue;
    const wsAgents = agentsByWorkspace.get(rawWs.workspaceId) ?? [];
    const activeAgentCount = wsAgents.filter((a) => !a.isArchived).length;
    const archivedAgentCount = wsAgents.filter((a) => a.isArchived).length;
    const runningAgentCount = wsAgents.filter((a) => a.isRunning).length;
    const totalTimelineRows = wsAgents.reduce((acc, a) => acc + a.timelineRows, 0);
    const estimatedBytes = wsAgents.reduce(
      (acc, a) => acc + a.jsonSizeBytes + a.timelineEstimatedBytes,
      0,
    );
    const providerTotalBytes = wsAgents.reduce((acc, a) => acc + a.providerTotalBytes, 0);
    const isArchived = Boolean(rawWs.archivedAt);
    const isEmpty = !isArchived && activeAgentCount === 0;

    let latestTs = Date.parse(rawWs.updatedAt ?? rawWs.createdAt ?? "") || 0;
    for (const a of wsAgents) {
      const aTs = Date.parse(a.lastActivityAt ?? a.updatedAt ?? "") || 0;
      if (aTs > latestTs) latestTs = aTs;
    }
    const lastActivityAt = latestTs > 0 ? new Date(latestTs).toISOString() : null;
    const isQuiet =
      !isArchived &&
      !isEmpty &&
      runningAgentCount === 0 &&
      latestTs > 0 &&
      latestTs < quietCutoffMs;

    const proj = rawWs.projectId ? projectMap.get(rawWs.projectId) : undefined;
    const title = (rawWs.title || rawWs.displayName || rawWs.workspaceId).trim();

    workspaces.push({
      workspaceId: rawWs.workspaceId,
      projectId: rawWs.projectId ?? null,
      projectName: proj?.name ?? (rawWs.cwd ? path.basename(rawWs.cwd) : null),
      title,
      displayName: rawWs.displayName || title,
      cwd: rawWs.cwd ?? "",
      kind: rawWs.kind ?? "local_checkout",
      branch: rawWs.branch ?? null,
      isPaseoOwnedWorktree: Boolean(rawWs.isPaseoOwnedWorktree),
      isPaseoOwnedDirectory: Boolean(rawWs.isPaseoOwnedDirectory),
      background: Boolean(rawWs.background),
      createdAt: rawWs.createdAt ?? null,
      updatedAt: rawWs.updatedAt ?? null,
      archivedAt: rawWs.archivedAt ?? null,
      isArchived,
      activeAgentCount,
      archivedAgentCount,
      runningAgentCount,
      totalTimelineRows,
      estimatedBytes,
      providerTotalBytes,
      isEmpty,
      isQuiet,
      lastActivityAt,
      agents: wsAgents,
    });
  }

  workspaces.sort((a, b) => {
    const tsA = Date.parse(a.lastActivityAt ?? a.updatedAt ?? a.createdAt ?? "") || 0;
    const tsB = Date.parse(b.lastActivityAt ?? b.updatedAt ?? b.createdAt ?? "") || 0;
    return tsB - tsA;
  });

  // Detect orphaned SQLite scopes & orphan attachment/artifact files
  const orphanScopeIds: string[] = [];
  for (const scopeAgentId of sqliteSnap.allScopeAgentIds) {
    if (!agentIdsPresent.has(scopeAgentId)) {
      orphanScopeIds.push(scopeAgentId);
    }
  }

  const orphanFiles = await scanOrphanFiles(
    paseoHome,
    agentReferencedTokens,
    settings.orphanGraceHours,
  );
  const orphanFilesBytes = orphanFiles.reduce((acc, f) => acc + f.sizeBytes, 0);

  const archivedAgentsList = agents.filter((a) => a.isArchived);
  const archivedAgentsEstimatedBytes = archivedAgentsList.reduce(
    (acc, a) => acc + a.jsonSizeBytes + a.timelineEstimatedBytes,
    0,
  );
  const archivedAgentsProviderBytes = archivedAgentsList.reduce(
    (acc, a) => acc + a.providerTotalBytes,
    0,
  );

  return {
    generatedAt: new Date().toISOString(),
    paseoHome,
    paseoCliAvailable: Boolean(resolvePaseoCli()),
    sqliteAvailable: sqliteSnap.available,
    summary: {
      totalWorkspaces: workspaces.length,
      activeWorkspaces: workspaces.filter((w) => !w.isArchived).length,
      archivedWorkspaces: workspaces.filter((w) => w.isArchived).length,
      emptyActiveWorkspaces: workspaces.filter((w) => w.isEmpty).length,
      quietActiveWorkspaces: workspaces.filter((w) => w.isQuiet).length,
      totalAgents: agents.length,
      activeAgents: agents.filter((a) => !a.isArchived).length,
      archivedAgents: archivedAgentsList.length,
      runningAgents: agents.filter((a) => a.isRunning).length,
      orphanTimelineScopes: orphanScopeIds.length,
      orphanFileCount: orphanFiles.length,
      orphanFilesBytes,
      paseoDbBytes: diskResult.paseoDbBytes,
      paseoDbWalBytes: diskResult.paseoDbWalBytes,
      totalPaseoDataBytes: diskResult.totalPaseoDataBytes,
      archivedAgentsEstimatedBytes,
      archivedAgentsProviderBytes,
    },
    projects: Array.from(projectMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    providers: Array.from(providersSet).sort(),
    workspaces,
    agents,
    diskBuckets: diskResult.buckets,
    orphanScopeIds,
    orphanFiles,
  };
}

export function buildSidebarSummary(snapshot: InventorySnapshot): SidebarSummary {
  return {
    emptyWorkspaceCount: snapshot.summary.emptyActiveWorkspaces,
    quietWorkspaceCount: snapshot.summary.quietActiveWorkspaces,
    archivedAgentCount: snapshot.summary.archivedAgents,
    archivedWorkspaceCount: snapshot.summary.archivedWorkspaces,
    orphanFileCount: snapshot.summary.orphanFileCount,
    paseoDbBytes: snapshot.summary.paseoDbBytes,
  };
}
