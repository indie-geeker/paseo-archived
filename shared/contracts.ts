import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const vaultSettingsSchema = z.object({
  sidebarSlot: z.enum(["footer", "header"]).default("footer"),
  inactiveDaysThreshold: z.number().int().min(1).max(365).default(7),
  defaultDeleteProviderFiles: z.boolean().default(false),
  deleteMode: z.enum(["trash", "permanent"]).default("trash"),
  showSidebarBadge: z.boolean().default(true),
  orphanGraceHours: z.number().int().min(1).max(720).default(24),
});

export type VaultSettings = z.infer<typeof vaultSettingsSchema>;

export const vaultSettings = defineSettings({
  id: "vault-settings",
  scope: "host",
  version: 1,
  schema: vaultSettingsSchema,
});

export const providerFileSchema = z.object({
  path: z.string(),
  provider: z.string(),
  kind: z.enum(["file", "directory"]),
  sizeBytes: z.number(),
  exists: z.boolean(),
});

export type ProviderFileItem = z.infer<typeof providerFileSchema>;

export const agentRecordSchema = z.object({
  id: z.string(),
  shortId: z.string(),
  title: z.string(),
  provider: z.string(),
  model: z.string().nullable(),
  status: z.string(),
  workspaceId: z.string().nullable(),
  workspaceName: z.string().nullable(),
  workspaceArchived: z.boolean(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  cwd: z.string(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  lastActivityAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  isArchived: z.boolean(),
  isRunning: z.boolean(),
  jsonPath: z.string(),
  jsonSizeBytes: z.number(),
  timelineRows: z.number(),
  timelineEstimatedBytes: z.number(),
  providerSessionId: z.string().nullable(),
  providerFiles: z.array(providerFileSchema),
  providerTotalBytes: z.number(),
});

export type AgentRecord = z.infer<typeof agentRecordSchema>;

export const workspaceRecordSchema = z.object({
  workspaceId: z.string(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  title: z.string(),
  displayName: z.string(),
  cwd: z.string(),
  kind: z.string(),
  branch: z.string().nullable(),
  isPaseoOwnedWorktree: z.boolean(),
  isPaseoOwnedDirectory: z.boolean(),
  background: z.boolean(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  isArchived: z.boolean(),
  activeAgentCount: z.number(),
  archivedAgentCount: z.number(),
  runningAgentCount: z.number(),
  totalTimelineRows: z.number(),
  estimatedBytes: z.number(),
  providerTotalBytes: z.number(),
  isEmpty: z.boolean(),
  isQuiet: z.boolean(),
  lastActivityAt: z.string().nullable(),
  agents: z.array(agentRecordSchema),
});

export type WorkspaceRecord = z.infer<typeof workspaceRecordSchema>;

export const diskBucketSchema = z.object({
  id: z.string(),
  label: z.string(),
  path: z.string(),
  sizeBytes: z.number(),
  fileCount: z.number(),
  category: z.enum(["database", "agents", "attachments", "logs", "metadata", "other"]),
});

export type DiskBucket = z.infer<typeof diskBucketSchema>;

export const orphanFileSchema = z.object({
  id: z.string(),
  bucket: z.enum([
    "paseo-attachments",
    "desktop-attachments",
    "uploads",
    "creations",
    "agent-requests",
  ]),
  path: z.string(),
  name: z.string(),
  sizeBytes: z.number(),
  modifiedAt: z.string(),
  kind: z.enum(["file", "directory"]),
});

export type OrphanFileItem = z.infer<typeof orphanFileSchema>;

export const inventorySnapshotSchema = z.object({
  generatedAt: z.string(),
  paseoHome: z.string(),
  paseoCliAvailable: z.boolean(),
  sqliteAvailable: z.boolean(),
  summary: z.object({
    totalWorkspaces: z.number(),
    activeWorkspaces: z.number(),
    archivedWorkspaces: z.number(),
    emptyActiveWorkspaces: z.number(),
    quietActiveWorkspaces: z.number(),
    totalAgents: z.number(),
    activeAgents: z.number(),
    archivedAgents: z.number(),
    runningAgents: z.number(),
    orphanTimelineScopes: z.number(),
    orphanFileCount: z.number(),
    orphanFilesBytes: z.number(),
    paseoDbBytes: z.number(),
    paseoDbWalBytes: z.number(),
    totalPaseoDataBytes: z.number(),
    archivedAgentsEstimatedBytes: z.number(),
    archivedAgentsProviderBytes: z.number(),
  }),
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      rootPath: z.string().nullable(),
    }),
  ),
  providers: z.array(z.string()),
  workspaces: z.array(workspaceRecordSchema),
  agents: z.array(agentRecordSchema),
  diskBuckets: z.array(diskBucketSchema),
  orphanScopeIds: z.array(z.string()),
  orphanFiles: z.array(orphanFileSchema),
});

export type InventorySnapshot = z.infer<typeof inventorySnapshotSchema>;

export const sidebarSummarySchema = z.object({
  emptyWorkspaceCount: z.number(),
  quietWorkspaceCount: z.number(),
  archivedAgentCount: z.number(),
  archivedWorkspaceCount: z.number(),
  orphanFileCount: z.number(),
  paseoDbBytes: z.number(),
});

export type SidebarSummary = z.infer<typeof sidebarSummarySchema>;

export const deletePreviewInputSchema = z.object({
  agentIds: z.array(z.string()).default([]),
  workspaceIdsToArchive: z.array(z.string()).default([]),
  includeProviderFiles: z.boolean().default(false),
  deleteMode: z.enum(["trash", "permanent"]).default("trash"),
  excludeAgentId: z.string().optional(),
});

export const deletePreviewOutputSchema = z.object({
  deletableAgents: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      provider: z.string(),
      workspaceName: z.string().nullable(),
      jsonPath: z.string(),
      estimatedBytes: z.number(),
      providerFiles: z.array(providerFileSchema),
    }),
  ),
  skippedAgents: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      reason: z.string(),
    }),
  ),
  workspacesToArchive: z.array(
    z.object({
      workspaceId: z.string(),
      title: z.string(),
      isPaseoOwnedWorktree: z.boolean(),
      warnings: z.array(z.string()),
    }),
  ),
  orphanedParentWorkspaces: z.array(
    z.object({
      workspaceId: z.string(),
      title: z.string(),
      isPaseoOwnedWorktree: z.boolean(),
      warnings: z.array(z.string()),
    }),
  ),
  providerPaths: z.array(providerFileSchema),
  estimatedPaseoBytes: z.number(),
  estimatedProviderBytes: z.number(),
  deleteMode: z.enum(["trash", "permanent"]),
});

export type DeletePreviewOutput = z.infer<typeof deletePreviewOutputSchema>;

export const executeCleanupInputSchema = z.object({
  agentIds: z.array(z.string()).default([]),
  workspaceIdsToArchive: z.array(z.string()).default([]),
  forceArchiveWorkspaces: z.boolean().default(false),
  includeProviderFiles: z.boolean().default(false),
  deleteMode: z.enum(["trash", "permanent"]).default("trash"),
  excludeAgentId: z.string().optional(),
});

export const executeCleanupOutputSchema = z.object({
  deletedAgentIds: z.array(z.string()),
  failedAgents: z.array(z.object({ id: z.string(), error: z.string() })),
  archivedWorkspaceIds: z.array(z.string()),
  failedWorkspaces: z.array(
    z.object({
      workspaceId: z.string(),
      error: z.string(),
      warnings: z.array(z.string()),
    }),
  ),
  cleanedProviderPaths: z.array(z.string()),
  failedProviderPaths: z.array(z.object({ path: z.string(), error: z.string() })),
  reclaimedBytesEstimate: z.number(),
});

export type ExecuteCleanupOutput = z.infer<typeof executeCleanupOutputSchema>;

export const archiveAgentInputSchema = z.object({
  agentId: z.string(),
});

export const archiveAgentOutputSchema = z.object({
  agentId: z.string(),
  archivedAt: z.string(),
});

export const vacuumDbOutputSchema = z.object({
  beforeBytes: z.number(),
  afterBytes: z.number(),
  reclaimedBytes: z.number(),
  removedOrphanScopes: z.number(),
});

export const cleanOrphanFilesInputSchema = z.object({
  paths: z.array(z.string()),
  deleteMode: z.enum(["trash", "permanent"]).default("trash"),
});

export const cleanOrphanFilesOutputSchema = z.object({
  cleanedPaths: z.array(z.string()),
  failed: z.array(z.object({ path: z.string(), error: z.string() })),
  reclaimedBytes: z.number(),
});

export const agentPreviewInputSchema = z.object({
  agentId: z.string(),
  limit: z.number().int().min(1).max(30).default(10),
});

export const agentPreviewOutputSchema = z.object({
  agentId: z.string(),
  totalRows: z.number(),
  samples: z.array(
    z.object({
      seqStart: z.number(),
      itemType: z.string(),
      role: z.string().nullable(),
      text: z.string(),
    }),
  ),
});

export const getInventoryRpc = defineRpc({
  name: "vault.inventory",
  input: z.object({
    forceRefresh: z.boolean().optional(),
  }),
  output: inventorySnapshotSchema,
});

export const getSidebarSummaryRpc = defineRpc({
  name: "vault.sidebar_summary",
  input: z.object({}),
  output: sidebarSummarySchema,
});

export const previewCleanupRpc = defineRpc({
  name: "vault.preview_cleanup",
  input: deletePreviewInputSchema,
  output: deletePreviewOutputSchema,
});

export const executeCleanupRpc = defineRpc({
  name: "vault.execute_cleanup",
  input: executeCleanupInputSchema,
  output: executeCleanupOutputSchema,
});

export const archiveAgentRpc = defineRpc({
  name: "vault.archive_agent",
  input: archiveAgentInputSchema,
  output: archiveAgentOutputSchema,
});

export const vacuumDbRpc = defineRpc({
  name: "vault.vacuum_db",
  input: z.object({
    removeOrphanScopes: z.boolean().default(true),
  }),
  output: vacuumDbOutputSchema,
});

export const cleanOrphanFilesRpc = defineRpc({
  name: "vault.clean_orphan_files",
  input: cleanOrphanFilesInputSchema,
  output: cleanOrphanFilesOutputSchema,
});

export const getAgentPreviewRpc = defineRpc({
  name: "vault.agent_preview",
  input: agentPreviewInputSchema,
  output: agentPreviewOutputSchema,
});
