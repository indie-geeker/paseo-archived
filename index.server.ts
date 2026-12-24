import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import {
  archiveAgentRpc,
  cleanOrphanFilesRpc,
  executeCleanupRpc,
  getAgentPreviewRpc,
  getInventoryRpc,
  getSidebarSummaryRpc,
  previewCleanupRpc,
  vacuumDbRpc,
  vaultSettings,
  vaultSettingsSchema,
  type InventorySnapshot,
  type VaultSettings,
} from "./shared/contracts";
import {
  archiveSingleAgent,
  buildDeletePreview,
  cleanOrphanArtifactFiles,
  executeCleanupPlan,
  getAgentPreviewSamples,
  runDatabaseVacuum,
} from "./server/actions";
import { resolvePaseoHome } from "./server/paths";
import { buildSidebarSummary, scanVaultInventory } from "./server/scanner";

const CACHE_TTL_MS = 12_000;

export default function contribute(server: PluginServerContext) {
  const settingsHandle = server.registerSettings(vaultSettings);
  let cachedSettings: VaultSettings = vaultSettingsSchema.parse({});
  let cachedSnapshot: { data: InventorySnapshot; expiresAt: number } | null = null;
  let inFlightScan: Promise<InventorySnapshot> | null = null;

  const invalidateCache = () => {
    cachedSnapshot = null;
  };

  const loadSettings = async (): Promise<VaultSettings> => {
    try {
      const state = await settingsHandle.read();
      if (state.status === "ready") {
        cachedSettings = vaultSettingsSchema.parse(state.values);
      }
    } catch {
      // keep defaults
    }
    return cachedSettings;
  };

  void loadSettings();
  const stopSettingsSub = settingsHandle.subscribe((state) => {
    if (state.status === "ready") {
      cachedSettings = vaultSettingsSchema.parse(state.values);
      invalidateCache();
    }
  });

  const getSnapshot = async (
    paseo: PluginHandlerContext["paseo"],
    forceRefresh = false,
  ): Promise<InventorySnapshot> => {
    const now = Date.now();
    if (!forceRefresh && cachedSnapshot && cachedSnapshot.expiresAt > now) {
      return cachedSnapshot.data;
    }
    if (!forceRefresh && inFlightScan) {
      return inFlightScan;
    }
    const settings = await loadSettings();
    const promise = scanVaultInventory(paseo, settings)
      .then((data) => {
        cachedSnapshot = { data, expiresAt: Date.now() + CACHE_TTL_MS };
        return data;
      })
      .finally(() => {
        inFlightScan = null;
      });
    inFlightScan = promise;
    return promise;
  };

  server.handle(getInventoryRpc, async (input, ctx) => {
    return getSnapshot(ctx.paseo, Boolean(input.forceRefresh));
  });

  server.handle(getSidebarSummaryRpc, async (_input, ctx) => {
    const snapshot = await getSnapshot(ctx.paseo, false);
    return buildSidebarSummary(snapshot);
  });

  server.handle(previewCleanupRpc, async (input, ctx) => {
    const snapshot = await getSnapshot(ctx.paseo, true);
    return buildDeletePreview(input, snapshot);
  });

  server.handle(executeCleanupRpc, async (input, ctx) => {
    const snapshot = await getSnapshot(ctx.paseo, true);
    const result = await executeCleanupPlan(input, snapshot, ctx.paseo);
    invalidateCache();
    return result;
  });

  server.handle(archiveAgentRpc, async (input, ctx) => {
    const result = await archiveSingleAgent(input.agentId, ctx.paseo);
    invalidateCache();
    return result;
  });

  server.handle(vacuumDbRpc, async (input, ctx) => {
    const snapshot = await getSnapshot(ctx.paseo, true);
    const result = await runDatabaseVacuum(input.removeOrphanScopes, snapshot);
    invalidateCache();
    return result;
  });

  server.handle(cleanOrphanFilesRpc, async (input) => {
    const result = await cleanOrphanArtifactFiles(
      input.paths,
      input.deleteMode,
      resolvePaseoHome(),
    );
    invalidateCache();
    return result;
  });

  server.handle(getAgentPreviewRpc, async (input) => {
    return getAgentPreviewSamples(resolvePaseoHome(), input.agentId, input.limit);
  });

  // Invalidate cache when workspaces or agents change lifecycle state
  const offWsArchive = server.addHook("workspace.archive.after", async () => {
    invalidateCache();
  });
  const offWsCreate = server.addHook("workspace.create.after", async () => {
    invalidateCache();
  });
  const offAgentArchive = server.addHook("agent.archive.after", async () => {
    invalidateCache();
  });
  const offAgentCreate = server.addHook("agent.create.after", async () => {
    invalidateCache();
  });
  const offAgentClose = server.addHook("agent.close.after", async () => {
    invalidateCache();
  });

  return () => {
    stopSettingsSub();
    offWsArchive();
    offWsCreate();
    offAgentArchive();
    offAgentCreate();
    offAgentClose();
  };
}
