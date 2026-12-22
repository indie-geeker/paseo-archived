import {
  type PluginScreenProps,
  useRpc,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  ProviderIcon,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  archiveAgentRpc,
  cleanOrphanFilesRpc,
  executeCleanupRpc,
  getInventoryRpc,
  vacuumDbRpc,
  vaultSettings,
  vaultSettingsSchema,
  type AgentRecord,
  type WorkspaceRecord,
} from "../shared/contracts";
import { formatBytes, formatRelativeTime } from "../shared/format";
import {
  ActionButton,
  AgentPreviewModal,
  Checkbox,
  ConfirmCleanupModal,
  type ConfirmCleanupRequest,
  FilterChip,
  IconButton,
  NavSummaryCard,
  PillBadge,
  SegmentedControl,
} from "./components";
import { messages } from "./i18n";

type VaultTab = "empty" | "agents" | "archived_workspaces" | "disk";
type AgentStatusFilter = "archived" | "closed" | "all";
type AgentSortKey = "recent" | "size" | "rows";

const INITIAL_SESSIONS_PER_WS = 2;
const INITIAL_ORPHAN_ROWS = 40;

function parseInitialTab(tab?: string): VaultTab {
  if (tab === "agents" || tab === "archived_workspaces" || tab === "disk" || tab === "empty") {
    return tab;
  }
  return "empty";
}

export function ArchiveVaultScreen({
  theme,
  layout,
  params,
  navigation,
}: PluginScreenProps) {
  const { t, locale } = useTranslation(messages);
  const toast = useToast();
  const queryClient = useQueryClient();

  const fetchInventory = useRpc(getInventoryRpc);
  const runCleanup = useRpc(executeCleanupRpc);
  const runArchiveAgent = useRpc(archiveAgentRpc);
  const runVacuum = useRpc(vacuumDbRpc);
  const runCleanOrphans = useRpc(cleanOrphanFilesRpc);

  const settingsState = useSettings(vaultSettings);
  const settings =
    settingsState.status === "ready"
      ? vaultSettingsSchema.parse(settingsState.values)
      : vaultSettingsSchema.parse({});

  const [activeTab, setActiveTab] = useState<VaultTab>(() => parseInitialTab(params.tab));
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AgentStatusFilter>("archived");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [selectedProvider, setSelectedProvider] = useState<string>("all");
  const [sortBy, setSortBy] = useState<AgentSortKey>("recent");
  const [selectedAgentIds, setSelectedAgentIds] = useState<Set<string>>(() => new Set());
  const [selectedOrphanPaths, setSelectedOrphanPaths] = useState<Set<string>>(() => new Set());
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<Set<string>>(() => new Set());
  const [showAllOrphans, setShowAllOrphans] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmCleanupRequest | null>(null);
  const [previewAgent, setPreviewAgent] = useState<AgentRecord | null>(null);

  const inventoryQuery = useQuery({
    queryKey: ["vault-inventory"],
    queryFn: () => fetchInventory({ forceRefresh: false }),
  });

  const refreshInventory = async () => {
    const fresh = await fetchInventory({ forceRefresh: true });
    queryClient.setQueryData(["vault-inventory"], fresh);
    await queryClient.invalidateQueries({ queryKey: ["vault-sidebar-summary"] });
  };

  const cleanupMutation = useMutation({
    mutationFn: runCleanup,
    onSuccess: async (res) => {
      setConfirmRequest(null);
      setSelectedAgentIds(new Set());
      const failedCount =
        res.failedAgents.length + res.failedWorkspaces.length + res.failedProviderPaths.length;
      if (failedCount > 0) {
        const firstReason =
          res.failedWorkspaces[0]?.warnings[0] ||
          res.failedWorkspaces[0]?.error ||
          res.failedAgents[0]?.error ||
          res.failedProviderPaths[0]?.error ||
          "";
        toast.show(
          `${t("toastCleanupPartial", {
            deleted: res.deletedAgentIds.length + res.archivedWorkspaceIds.length,
            failed: failedCount,
          })}${firstReason ? ` (${firstReason})` : ""}`,
          { variant: "warning", durationMs: 6000 },
        );
      } else {
        toast.show(
          t("toastCleanupDone", {
            agents: res.deletedAgentIds.length,
            workspaces: res.archivedWorkspaceIds.length,
            size: formatBytes(res.reclaimedBytesEstimate),
          }),
          { variant: "success" },
        );
      }
      await refreshInventory();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const archiveAgentMutation = useMutation({
    mutationFn: (agentId: string) => runArchiveAgent({ agentId }),
    onSuccess: async () => {
      toast.show(t("toastArchivedAgent"), { variant: "success" });
      await refreshInventory();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const vacuumMutation = useMutation({
    mutationFn: () => runVacuum({ removeOrphanScopes: true }),
    onSuccess: async (res) => {
      toast.show(
        t("toastVacuumDone", {
          before: formatBytes(res.beforeBytes),
          after: formatBytes(res.afterBytes),
          reclaimed: formatBytes(res.reclaimedBytes),
        }),
        { variant: "success" },
      );
      await refreshInventory();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const orphanCleanMutation = useMutation({
    mutationFn: (paths: string[]) =>
      runCleanOrphans({ paths, deleteMode: settings.deleteMode }),
    onSuccess: async (res) => {
      setSelectedOrphanPaths(new Set());
      toast.show(
        t("toastOrphansDone", {
          count: res.cleanedPaths.length,
          size: formatBytes(res.reclaimedBytes),
        }),
        { variant: res.failed.length > 0 ? "warning" : "success" },
      );
      await refreshInventory();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const snapshot = inventoryQuery.data;
  const queryLower = searchQuery.trim().toLowerCase();

  const matchesSearch = (parts: Array<string | null | undefined>): boolean => {
    if (!queryLower) return true;
    return parts.some((p) => (p ?? "").toLowerCase().includes(queryLower));
  };

  // Compute only the projects relevant to the currently active tab so we never show a wall of empty chips
  const relevantProjects = useMemo(() => {
    if (!snapshot) return [];
    const counts = new Map<string, number>();

    if (activeTab === "empty") {
      for (const w of snapshot.workspaces) {
        if ((w.isEmpty || w.isQuiet) && w.projectId) {
          counts.set(w.projectId, (counts.get(w.projectId) ?? 0) + 1);
        }
      }
    } else if (activeTab === "archived_workspaces") {
      for (const w of snapshot.workspaces) {
        if (w.isArchived && w.projectId) {
          counts.set(w.projectId, (counts.get(w.projectId) ?? 0) + 1);
        }
      }
    } else if (activeTab === "agents") {
      for (const a of snapshot.agents) {
        if (statusFilter === "archived" && !a.isArchived) continue;
        if (statusFilter === "closed" && (a.isArchived || a.status !== "closed")) continue;
        if (a.projectId) {
          counts.set(a.projectId, (counts.get(a.projectId) ?? 0) + 1);
        }
      }
    }

    return snapshot.projects
      .filter((p) => counts.has(p.id) || p.id === selectedProjectId)
      .map((p) => ({
        id: p.id,
        name: p.name,
        count: counts.get(p.id) ?? 0,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [snapshot, activeTab, statusFilter, selectedProjectId]);

  const relevantProviders = useMemo(() => {
    if (!snapshot || activeTab !== "agents") return [];
    const counts = new Map<string, number>();
    for (const a of snapshot.agents) {
      if (statusFilter === "archived" && !a.isArchived) continue;
      if (statusFilter === "closed" && (a.isArchived || a.status !== "closed")) continue;
      counts.set(a.provider, (counts.get(a.provider) ?? 0) + 1);
    }
    return snapshot.providers
      .filter((p) => counts.has(p) || p === selectedProvider)
      .map((p) => ({ id: p, count: counts.get(p) ?? 0 }));
  }, [snapshot, activeTab, statusFilter, selectedProvider]);

  const emptyWorkspaces = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.workspaces.filter(
      (w) =>
        w.isEmpty &&
        (selectedProjectId === "all" || w.projectId === selectedProjectId) &&
        matchesSearch([
          w.title,
          w.workspaceId,
          w.projectName,
          w.cwd,
          ...w.agents.map((a) => a.title),
          ...w.agents.map((a) => a.id),
        ]),
    );
  }, [snapshot, selectedProjectId, queryLower]);

  const quietWorkspaces = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.workspaces.filter(
      (w) =>
        w.isQuiet &&
        (selectedProjectId === "all" || w.projectId === selectedProjectId) &&
        matchesSearch([
          w.title,
          w.workspaceId,
          w.projectName,
          w.cwd,
          ...w.agents.map((a) => a.title),
        ]),
    );
  }, [snapshot, selectedProjectId, queryLower]);

  const archivedWorkspaces = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.workspaces.filter(
      (w) =>
        w.isArchived &&
        (selectedProjectId === "all" || w.projectId === selectedProjectId) &&
        matchesSearch([
          w.title,
          w.workspaceId,
          w.projectName,
          w.cwd,
          ...w.agents.map((a) => a.title),
        ]),
    );
  }, [snapshot, selectedProjectId, queryLower]);

  const filteredAgents = useMemo(() => {
    if (!snapshot) return [];
    const list = snapshot.agents.filter((a) => {
      if (statusFilter === "archived" && !a.isArchived) return false;
      if (statusFilter === "closed" && (a.isArchived || a.status !== "closed")) return false;
      if (selectedProjectId !== "all" && a.projectId !== selectedProjectId) return false;
      if (selectedProvider !== "all" && a.provider !== selectedProvider) return false;
      return matchesSearch([
        a.title,
        a.id,
        a.workspaceName,
        a.workspaceId,
        a.projectName,
        a.provider,
        a.model,
        a.cwd,
      ]);
    });

    const sorted = [...list];
    if (sortBy === "size") {
      sorted.sort(
        (a, b) =>
          b.jsonSizeBytes +
          b.timelineEstimatedBytes +
          b.providerTotalBytes -
          (a.jsonSizeBytes + a.timelineEstimatedBytes + a.providerTotalBytes),
      );
    } else if (sortBy === "rows") {
      sorted.sort((a, b) => b.timelineRows - a.timelineRows);
    }
    return sorted;
  }, [snapshot, statusFilter, selectedProjectId, selectedProvider, sortBy, queryLower]);

  const openConfirmFor = (agentIds: string[], workspaceIdsToArchive: string[]) => {
    setConfirmRequest({
      agentIds,
      workspaceIdsToArchive,
      defaultIncludeProviderFiles: settings.defaultDeleteProviderFiles,
      defaultDeleteMode: settings.deleteMode,
    });
  };

  const toggleAgentSelection = (id: string) => {
    setSelectedAgentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleOrphanSelection = (filePath: string) => {
    setSelectedOrphanPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const toggleWorkspaceExpanded = (workspaceId: string) => {
    setExpandedWorkspaces((prev) => {
      const next = new Set(prev);
      if (next.has(workspaceId)) next.delete(workspaceId);
      else next.add(workspaceId);
      return next;
    });
  };

  const getAgentStatusBadge = (agent: AgentRecord) => {
    if (agent.isRunning) {
      return { label: t("badgeRunning"), tone: "success" as const };
    }
    if (agent.isArchived) {
      return { label: t("badgeArchived"), tone: "warning" as const };
    }
    if (agent.status === "idle") {
      return { label: t("badgeIdle"), tone: "muted" as const };
    }
    return { label: t("badgeClosed"), tone: "muted" as const };
  };

  const renderWorkspaceCard = (ws: WorkspaceRecord, mode: "empty" | "quiet" | "archived") => {
    const deletableAgentsInWs = ws.agents.filter((a) => !a.isRunning);
    const archivedAgentsInWs = ws.agents.filter((a) => a.isArchived);
    const isExpanded = expandedWorkspaces.has(ws.workspaceId);
    const visibleAgents = isExpanded ? ws.agents : ws.agents.slice(0, INITIAL_SESSIONS_PER_WS);
    const hiddenAgentCount = Math.max(0, ws.agents.length - visibleAgents.length);

    const metaParts: string[] = [];
    if (ws.projectName) metaParts.push(ws.projectName);
    if (ws.branch) metaParts.push(ws.branch);
    metaParts.push(formatRelativeTime(ws.lastActivityAt ?? ws.updatedAt, locale));
    if (ws.agents.length === 0) {
      metaParts.push(t("noAgentsInside"));
    } else {
      metaParts.push(t("paseoSizeLabel", { size: formatBytes(ws.estimatedBytes) }));
    }
    if (ws.providerTotalBytes > 0) {
      metaParts.push(t("providerFilesLabel", { size: formatBytes(ws.providerTotalBytes) }));
    }

    return (
      <View
        key={ws.workspaceId}
        style={{
          borderRadius: 12,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          overflow: "hidden",
        }}
      >
        {/* Workspace Header */}
        <View
          style={{
            flexDirection: layout.compact ? "column" : "row",
            justifyContent: "space-between",
            alignItems: layout.compact ? "flex-start" : "center",
            paddingHorizontal: layout.compact ? 14 : 16,
            paddingVertical: 13,
            gap: 10,
          }}
        >
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Text
                style={{
                  color: theme.colors.foreground,
                  fontSize: theme.fontSize?.base ?? 14,
                  fontWeight: "600",
                  flexShrink: 1,
                }}
                numberOfLines={1}
              >
                {ws.title}
              </Text>
              {mode === "empty" ? (
                <PillBadge label={t("badgeEmpty")} tone="warning" dot theme={theme} />
              ) : mode === "quiet" ? (
                <PillBadge label={t("badgeQuiet")} tone="muted" theme={theme} />
              ) : (
                <PillBadge label={t("badgeArchived")} tone="muted" theme={theme} />
              )}
              {ws.isPaseoOwnedWorktree ? (
                <PillBadge label={t("badgeWorktree")} tone="warning" theme={theme} />
              ) : null}
            </View>

            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: theme.fontSize?.sm ?? 12,
              }}
              numberOfLines={1}
            >
              {metaParts.join(" · ")}
            </Text>
          </View>

          {/* Quiet Action Cluster */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {mode !== "archived" && navigation?.openWorkspace ? (
              <IconButton
                icon="ExternalLink"
                label={t("openWorkspaceBtn")}
                onPress={() => navigation.openWorkspace({ workspaceId: ws.workspaceId })}
                theme={theme}
              />
            ) : null}
            {mode !== "archived" && ws.agents.length > 0 ? (
              <IconButton
                icon="Archive"
                label={t("archiveOnlyBtn")}
                onPress={() => openConfirmFor([], [ws.workspaceId])}
                theme={theme}
              />
            ) : null}
            {mode !== "archived" ? (
              <ActionButton
                label={
                  ws.agents.length === 0 ? t("archiveRemoveSidebarBtn") : t("cleanWorkspaceBtn")
                }
                icon={ws.agents.length === 0 ? "Archive" : "Trash2"}
                variant={ws.agents.length === 0 ? "secondary" : "danger"}
                compact
                onPress={() =>
                  openConfirmFor(
                    (mode === "empty" ? archivedAgentsInWs : deletableAgentsInWs).map((a) => a.id),
                    [ws.workspaceId],
                  )
                }
                theme={theme}
              />
            ) : deletableAgentsInWs.length > 0 ? (
              <ActionButton
                label={t("purgeResidualAgents")}
                icon="Trash2"
                variant="danger"
                compact
                onPress={() =>
                  openConfirmFor(
                    deletableAgentsInWs.map((a) => a.id),
                    [],
                  )
                }
                theme={theme}
              />
            ) : null}
          </View>
        </View>

        {/* Embedded Sessions List (lightweight, hairline-divided, click row to preview) */}
        {ws.agents.length > 0 ? (
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              backgroundColor: theme.colors.surface0,
            }}
          >
            {visibleAgents.map((agent, idx) => {
              const statusBadge = getAgentStatusBadge(agent);
              const isLastRow = idx === visibleAgents.length - 1 && hiddenAgentCount === 0 && !isExpanded;
              const agentSize = formatBytes(agent.jsonSizeBytes + agent.timelineEstimatedBytes);
              const subMeta = [
                agent.model ? `${agent.provider}/${agent.model}` : agent.provider,
                t("rowsLabel", { count: agent.timelineRows }),
                agentSize,
                ...(agent.providerTotalBytes > 0
                  ? [t("providerFilesLabel", { size: formatBytes(agent.providerTotalBytes) })]
                  : []),
              ].join(" · ");

              return (
                <View
                  key={agent.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingHorizontal: layout.compact ? 14 : 16,
                    paddingVertical: 9,
                    gap: 10,
                    borderBottomWidth: isLastRow ? 0 : 1,
                    borderBottomColor: theme.colors.border,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t("previewBtn")}: ${agent.title}`}
                    onPress={() => setPreviewAgent(agent)}
                    style={({ pressed }) => ({
                      flex: 1,
                      minWidth: 0,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      opacity: pressed ? 0.72 : 1,
                    })}
                  >
                    <ProviderIcon provider={agent.provider} size={14} />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text
                        style={{
                          color: theme.colors.foreground,
                          fontSize: theme.fontSize?.sm ?? 13,
                          fontWeight: "500",
                        }}
                        numberOfLines={1}
                      >
                        {agent.title}
                      </Text>
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                        }}
                        numberOfLines={1}
                      >
                        {subMeta}
                      </Text>
                    </View>
                  </Pressable>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <PillBadge
                      label={statusBadge.label}
                      tone={statusBadge.tone}
                      dot={agent.isRunning || agent.isArchived}
                      theme={theme}
                    />
                    {!agent.isRunning ? (
                      <IconButton
                        icon="Trash2"
                        label={t("deleteBtn")}
                        tone="danger"
                        onPress={() => openConfirmFor([agent.id], [])}
                        theme={theme}
                      />
                    ) : null}
                  </View>
                </View>
              );
            })}

            {ws.agents.length > INITIAL_SESSIONS_PER_WS ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => toggleWorkspaceExpanded(ws.workspaceId)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  paddingVertical: 8,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Icon
                  name={isExpanded ? "ChevronUp" : "ChevronDown"}
                  size={13}
                  color={theme.colors.foregroundMuted}
                />
                <Text
                  style={{
                    color: theme.colors.foregroundMuted,
                    fontSize: theme.fontSize?.sm ?? 12,
                    fontWeight: "500",
                  }}
                >
                  {isExpanded
                    ? t("collapseSessions")
                    : t("showMoreSessions", { count: hiddenAgentCount })}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  };

  if (inventoryQuery.isLoading && !snapshot) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.surface0,
        }}
      >
        <Loading />
      </View>
    );
  }

  if (inventoryQuery.error || !snapshot) {
    return (
      <View
        style={{
          flex: 1,
          padding: 24,
          gap: 12,
          backgroundColor: theme.colors.surface0,
        }}
      >
        <Text style={{ color: theme.colors.statusDanger, fontSize: theme.fontSize?.base ?? 14 }}>
          {inventoryQuery.error instanceof Error
            ? inventoryQuery.error.message
            : "Failed to load Paseo archive inventory"}
        </Text>
        <ActionButton
          label={t("refresh")}
          icon="RefreshCw"
          onPress={() => void refreshInventory()}
          theme={theme}
        />
      </View>
    );
  }

  const { summary } = snapshot;
  const maxBucketBytes = Math.max(1, ...snapshot.diskBuckets.map((b) => b.sizeBytes));
  const selectableVisibleAgents = filteredAgents.filter((a) => !a.isRunning);
  const allVisibleSelected =
    selectableVisibleAgents.length > 0 &&
    selectableVisibleAgents.every((a) => selectedAgentIds.has(a.id));
  const selectedAgentList = snapshot.agents.filter((a) => selectedAgentIds.has(a.id));
  const selectedEstBytes = selectedAgentList.reduce(
    (acc, a) => acc + a.jsonSizeBytes + a.timelineEstimatedBytes,
    0,
  );
  const visibleTotalBytes = filteredAgents.reduce(
    (acc, a) => acc + a.jsonSizeBytes + a.timelineEstimatedBytes,
    0,
  );
  const deletableEmptyWorkspaces = emptyWorkspaces.filter(
    (w) => w.cwd !== `${snapshot.paseoHome}-chat` && w.displayName !== ".paseo-chat",
  );

  const showFilterStrip =
    relevantProjects.length > 1 ||
    selectedProjectId !== "all" ||
    (activeTab === "agents" && (relevantProviders.length > 1 || selectedProvider !== "all"));

  const visibleOrphans = showAllOrphans
    ? snapshot.orphanFiles
    : snapshot.orphanFiles.slice(0, INITIAL_ORPHAN_ROWS);
  const hiddenOrphanCount = Math.max(0, snapshot.orphanFiles.length - visibleOrphans.length);
  const allOrphansSelected =
    snapshot.orphanFiles.length > 0 &&
    snapshot.orphanFiles.every((f) => selectedOrphanPaths.has(f.path));

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: layout.compact ? 14 : 28,
          paddingVertical: layout.compact ? 16 : 24,
        }}
      >
        <View
          style={{
            width: "100%",
            maxWidth: 1000,
            alignSelf: "center",
            gap: 20,
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
            }}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Icon name="Archive" size={18} color={theme.colors.accent} />
                <Text
                  style={{
                    color: theme.colors.foreground,
                    fontSize: theme.fontSize?.xl ?? 20,
                    fontWeight: "700",
                  }}
                  numberOfLines={1}
                >
                  {t("pluginName")}
                </Text>
              </View>
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: theme.fontSize?.sm ?? 12,
                }}
                numberOfLines={1}
              >
                {t("pluginSubtitle")}
              </Text>
            </View>

            <ActionButton
              label={inventoryQuery.isFetching ? t("refreshing") : t("refresh")}
              icon="RefreshCw"
              compact
              disabled={inventoryQuery.isFetching}
              onPress={() => void refreshInventory()}
              theme={theme}
            />
          </View>

          {/* Unified 4-Tab Summary & Navigation Strip */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <NavSummaryCard
              label={t("kpiEmpty")}
              value={String(summary.emptyActiveWorkspaces + summary.quietActiveWorkspaces)}
              sublabel={t("kpiEmptySub", {
                empty: summary.emptyActiveWorkspaces,
                quiet: summary.quietActiveWorkspaces,
              })}
              icon="FolderX"
              tone={summary.emptyActiveWorkspaces > 0 ? "warning" : "muted"}
              active={activeTab === "empty"}
              onPress={() => setActiveTab("empty")}
              theme={theme}
              compact={layout.compact}
            />
            <NavSummaryCard
              label={t("kpiArchivedAgents")}
              value={String(summary.archivedAgents)}
              sublabel={t("kpiArchivedAgentsSub", {
                size: formatBytes(summary.archivedAgentsEstimatedBytes),
                total: summary.totalAgents,
              })}
              icon="MessageSquareOff"
              tone="accent"
              active={activeTab === "agents"}
              onPress={() => setActiveTab("agents")}
              theme={theme}
              compact={layout.compact}
            />
            <NavSummaryCard
              label={t("kpiArchivedWs")}
              value={String(summary.archivedWorkspaces)}
              sublabel={t("kpiArchivedWsSub", { active: summary.activeWorkspaces })}
              icon="Archive"
              tone="muted"
              active={activeTab === "archived_workspaces"}
              onPress={() => setActiveTab("archived_workspaces")}
              theme={theme}
              compact={layout.compact}
            />
            <NavSummaryCard
              label={t("kpiDisk")}
              value={formatBytes(summary.totalPaseoDataBytes)}
              sublabel={t("kpiDiskSub", {
                db: formatBytes(summary.paseoDbBytes),
                orphans: summary.orphanFileCount,
              })}
              icon="HardDrive"
              tone={summary.orphanFileCount > 0 ? "warning" : "muted"}
              active={activeTab === "disk"}
              onPress={() => setActiveTab("disk")}
              theme={theme}
              compact={layout.compact}
            />
          </View>

          {/* Compact Search & Filter Toolbar (non-disk tabs) */}
          {activeTab !== "disk" ? (
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: layout.compact ? "column" : "row",
                  alignItems: layout.compact ? "stretch" : "center",
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    height: 36,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                    paddingHorizontal: 10,
                  }}
                >
                  <Icon name="Search" size={14} color={theme.colors.foregroundMuted} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder={t("searchPlaceholder")}
                    placeholderTextColor={theme.colors.foregroundMuted}
                    style={{
                      flex: 1,
                      color: theme.colors.foreground,
                      fontSize: theme.fontSize?.sm ?? 13,
                      paddingVertical: 0,
                    }}
                  />
                  {searchQuery ? (
                    <Pressable onPress={() => setSearchQuery("")}>
                      <Icon name="X" size={14} color={theme.colors.foregroundMuted} />
                    </Pressable>
                  ) : null}
                </View>

                {activeTab === "agents" ? (
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <SegmentedControl
                      value={statusFilter}
                      onChange={setStatusFilter}
                      options={[
                        { value: "archived", label: t("filterArchived") },
                        { value: "closed", label: t("filterClosed") },
                        { value: "all", label: t("filterAll") },
                      ]}
                      theme={theme}
                    />
                    <SegmentedControl
                      value={sortBy}
                      onChange={setSortBy}
                      options={[
                        { value: "recent", label: t("sortRecent") },
                        { value: "size", label: t("sortSize") },
                        { value: "rows", label: t("sortRows") },
                      ]}
                      theme={theme}
                    />
                  </View>
                ) : null}
              </View>

              {/* Single Horizontal Scroll Filter Strip (only projects/providers with actual items) */}
              {showFilterStrip ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6, alignItems: "center", paddingVertical: 1 }}
                >
                  {relevantProjects.length > 1 || selectedProjectId !== "all" ? (
                    <>
                      <FilterChip
                        label={t("allProjects")}
                        active={selectedProjectId === "all"}
                        onPress={() => setSelectedProjectId("all")}
                        theme={theme}
                      />
                      {relevantProjects.map((p) => (
                        <FilterChip
                          key={p.id}
                          label={p.name}
                          count={p.count}
                          active={selectedProjectId === p.id}
                          onPress={() => setSelectedProjectId(p.id)}
                          theme={theme}
                        />
                      ))}
                    </>
                  ) : null}

                  {activeTab === "agents" &&
                  (relevantProjects.length > 1 || selectedProjectId !== "all") &&
                  (relevantProviders.length > 1 || selectedProvider !== "all") ? (
                    <View
                      style={{
                        width: 1,
                        height: 16,
                        backgroundColor: theme.colors.border,
                        marginHorizontal: 4,
                      }}
                    />
                  ) : null}

                  {activeTab === "agents" &&
                  (relevantProviders.length > 1 || selectedProvider !== "all") ? (
                    <>
                      <FilterChip
                        label={t("allProviders")}
                        active={selectedProvider === "all"}
                        onPress={() => setSelectedProvider("all")}
                        theme={theme}
                      />
                      {relevantProviders.map((prov) => (
                        <FilterChip
                          key={prov.id}
                          label={prov.id}
                          count={prov.count}
                          active={selectedProvider === prov.id}
                          onPress={() => setSelectedProvider(prov.id)}
                          theme={theme}
                        />
                      ))}
                    </>
                  ) : null}
                </ScrollView>
              ) : null}
            </View>
          ) : null}

          {/* TAB 1: EMPTY & QUIET WORKSPACES */}
          {activeTab === "empty" ? (
            <View style={{ gap: 18 }}>
              {emptyWorkspaces.length === 0 && quietWorkspaces.length === 0 ? (
                <View
                  style={{
                    paddingVertical: 40,
                    paddingHorizontal: 20,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Icon name="CheckCircle2" size={24} color={theme.colors.statusSuccess} />
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.base ?? 14,
                    }}
                  >
                    {t("noEmptyWorkspaces")}
                  </Text>
                </View>
              ) : null}

              {emptyWorkspaces.length > 0 ? (
                <View style={{ gap: 10 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <Text
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: theme.fontSize?.sm ?? 12,
                        fontWeight: "600",
                      }}
                    >
                      {t("emptyWorkspacesSection")} · {emptyWorkspaces.length}
                    </Text>
                    {deletableEmptyWorkspaces.length > 0 ? (
                      <ActionButton
                        label={`${t("cleanAllEmpty")} (${deletableEmptyWorkspaces.length})`}
                        icon="Trash2"
                        variant="danger"
                        compact
                        onPress={() => {
                          const agentIds = deletableEmptyWorkspaces.flatMap((w) =>
                            w.agents.filter((a) => !a.isRunning).map((a) => a.id),
                          );
                          const wsIds = deletableEmptyWorkspaces.map((w) => w.workspaceId);
                          openConfirmFor(agentIds, wsIds);
                        }}
                        theme={theme}
                      />
                    ) : null}
                  </View>
                  {emptyWorkspaces.map((ws) => renderWorkspaceCard(ws, "empty"))}
                </View>
              ) : null}

              {quietWorkspaces.length > 0 ? (
                <View style={{ gap: 10 }}>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 12,
                      fontWeight: "600",
                    }}
                  >
                    {t("quietWorkspacesSection")} · {quietWorkspaces.length}
                  </Text>
                  {quietWorkspaces.map((ws) => renderWorkspaceCard(ws, "quiet"))}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* TAB 2: SESSIONS */}
          {activeTab === "agents" ? (
            <View
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor:
                  selectedAgentIds.size > 0 ? theme.colors.accent : theme.colors.border,
                backgroundColor: theme.colors.surface1,
                overflow: "hidden",
              }}
            >
              {/* Unified List Header / Selection Bar */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  gap: 10,
                  borderBottomWidth: filteredAgents.length > 0 ? 1 : 0,
                  borderBottomColor: theme.colors.border,
                  backgroundColor:
                    selectedAgentIds.size > 0 ? theme.colors.surface2 : theme.colors.surface1,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Checkbox
                    checked={allVisibleSelected}
                    disabled={selectableVisibleAgents.length === 0}
                    onToggle={() => {
                      if (allVisibleSelected) {
                        const next = new Set(selectedAgentIds);
                        for (const a of selectableVisibleAgents) next.delete(a.id);
                        setSelectedAgentIds(next);
                      } else {
                        const next = new Set(selectedAgentIds);
                        for (const a of selectableVisibleAgents) next.add(a.id);
                        setSelectedAgentIds(next);
                      }
                    }}
                    theme={theme}
                  />
                  <Text
                    style={{
                      color:
                        selectedAgentIds.size > 0
                          ? theme.colors.foreground
                          : theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 12,
                      fontWeight: selectedAgentIds.size > 0 ? "600" : "500",
                    }}
                  >
                    {selectedAgentIds.size > 0
                      ? `${t("selectedCount", { count: selectedAgentIds.size })} · ~${formatBytes(selectedEstBytes)}`
                      : `${t("sessionsCount", { count: filteredAgents.length })} · ~${formatBytes(visibleTotalBytes)}`}
                  </Text>
                </View>

                {selectedAgentIds.size > 0 ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <ActionButton
                      label={t("clearSelection")}
                      variant="ghost"
                      compact
                      onPress={() => setSelectedAgentIds(new Set())}
                      theme={theme}
                    />
                    <ActionButton
                      label={t("batchDeleteBtn")}
                      icon="Trash2"
                      variant="danger-solid"
                      compact
                      onPress={() => openConfirmFor(Array.from(selectedAgentIds), [])}
                      theme={theme}
                    />
                  </View>
                ) : null}
              </View>

              {/* Session Rows */}
              {filteredAgents.length === 0 ? (
                <View style={{ paddingVertical: 36, alignItems: "center" }}>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 13,
                    }}
                  >
                    {t("noAgentsFound")}
                  </Text>
                </View>
              ) : (
                filteredAgents.map((agent, idx) => {
                  const checked = selectedAgentIds.has(agent.id);
                  const statusBadge = getAgentStatusBadge(agent);
                  const isLast = idx === filteredAgents.length - 1;
                  const meta = [
                    ...(agent.projectName ? [agent.projectName] : []),
                    ...(agent.workspaceName ? [agent.workspaceName] : []),
                    t("rowsLabel", { count: agent.timelineRows }),
                    formatBytes(agent.jsonSizeBytes + agent.timelineEstimatedBytes),
                    ...(agent.providerTotalBytes > 0
                      ? [t("providerFilesLabel", { size: formatBytes(agent.providerTotalBytes) })]
                      : []),
                    formatRelativeTime(agent.lastActivityAt, locale),
                  ].join(" · ");

                  return (
                    <View
                      key={agent.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                        gap: 10,
                        borderBottomWidth: isLast ? 0 : 1,
                        borderBottomColor: theme.colors.border,
                        backgroundColor: checked ? theme.colors.surface2 : "transparent",
                      }}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={agent.isRunning}
                        onToggle={() => toggleAgentSelection(agent.id)}
                        theme={theme}
                      />

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${t("previewBtn")}: ${agent.title}`}
                        onPress={() => setPreviewAgent(agent)}
                        style={({ pressed }) => ({
                          flex: 1,
                          minWidth: 0,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          opacity: pressed ? 0.72 : 1,
                        })}
                      >
                        <ProviderIcon provider={agent.provider} size={15} />
                        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                            }}
                          >
                            <Text
                              style={{
                                color: theme.colors.foreground,
                                fontSize: theme.fontSize?.base ?? 14,
                                fontWeight: "500",
                                flexShrink: 1,
                              }}
                              numberOfLines={1}
                            >
                              {agent.title}
                            </Text>
                            <PillBadge
                              label={statusBadge.label}
                              tone={statusBadge.tone}
                              dot={agent.isRunning || agent.isArchived}
                              theme={theme}
                            />
                          </View>
                          <Text
                            style={{
                              color: theme.colors.foregroundMuted,
                              fontSize: theme.fontSize?.sm ?? 12,
                            }}
                            numberOfLines={1}
                          >
                            {meta}
                          </Text>
                        </View>
                      </Pressable>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                        {!agent.isArchived && !agent.isRunning ? (
                          <IconButton
                            icon="Archive"
                            label={t("archiveBtn")}
                            disabled={archiveAgentMutation.isPending}
                            onPress={() => archiveAgentMutation.mutate(agent.id)}
                            theme={theme}
                          />
                        ) : null}
                        {!agent.isRunning ? (
                          <IconButton
                            icon="Trash2"
                            label={t("deleteBtn")}
                            tone="danger"
                            onPress={() => openConfirmFor([agent.id], [])}
                            theme={theme}
                          />
                        ) : null}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          ) : null}

          {/* TAB 3: ARCHIVED WORKSPACES */}
          {activeTab === "archived_workspaces" ? (
            <View style={{ gap: 12 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                }}
              >
                <Icon name="Info" size={14} color={theme.colors.foregroundMuted} />
                <Text
                  style={{
                    flex: 1,
                    color: theme.colors.foregroundMuted,
                    fontSize: theme.fontSize?.sm ?? 12,
                  }}
                >
                  {t("archivedWsNotice")}
                </Text>
              </View>

              {archivedWorkspaces.length === 0 ? (
                <View
                  style={{
                    paddingVertical: 36,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 13,
                    }}
                  >
                    {t("noArchivedWorkspaces")}
                  </Text>
                </View>
              ) : (
                archivedWorkspaces.map((ws) => renderWorkspaceCard(ws, "archived"))
              )}
            </View>
          ) : null}

          {/* TAB 4: DISK & ORPHANS */}
          {activeTab === "disk" ? (
            <View style={{ gap: 16 }}>
              {/* SQLite Maintenance */}
              <View
                style={{
                  padding: 16,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  flexDirection: layout.compact ? "column" : "row",
                  justifyContent: "space-between",
                  alignItems: layout.compact ? "flex-start" : "center",
                  gap: 12,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: theme.fontSize?.base ?? 14,
                      fontWeight: "600",
                    }}
                  >
                    {t("sqliteCardTitle")}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 12,
                    }}
                  >
                    {t("sqliteCardDesc")}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 12,
                      paddingTop: 2,
                    }}
                  >
                    DB {formatBytes(summary.paseoDbBytes)} · WAL {formatBytes(summary.paseoDbWalBytes)}{" "}
                    · {t("orphanScopesLabel", { count: summary.orphanTimelineScopes })}
                  </Text>
                </View>

                <ActionButton
                  label={vacuumMutation.isPending ? t("vacuumRunning") : t("vacuumBtn")}
                  icon="Database"
                  variant="primary"
                  compact
                  disabled={vacuumMutation.isPending || !snapshot.sqliteAvailable}
                  onPress={() => vacuumMutation.mutate()}
                  theme={theme}
                />
              </View>

              {/* Storage Breakdown */}
              <View
                style={{
                  padding: 16,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  gap: 12,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: theme.fontSize?.base ?? 14,
                      fontWeight: "600",
                    }}
                  >
                    {t("diskBreakdownTitle")}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 12,
                      fontWeight: "600",
                    }}
                  >
                    {formatBytes(summary.totalPaseoDataBytes)}
                  </Text>
                </View>

                <View style={{ gap: 10 }}>
                  {snapshot.diskBuckets.map((bucket) => {
                    const ratio = Math.max(2, Math.round((bucket.sizeBytes / maxBucketBytes) * 100));
                    return (
                      <View key={bucket.id} style={{ gap: 5 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: theme.colors.foreground,
                              fontSize: theme.fontSize?.sm ?? 12,
                            }}
                          >
                            {bucket.label}{" "}
                            <Text style={{ color: theme.colors.foregroundMuted }}>
                              ({bucket.fileCount})
                            </Text>
                          </Text>
                          <Text
                            style={{
                              color: theme.colors.foregroundMuted,
                              fontSize: theme.fontSize?.sm ?? 12,
                              fontWeight: "500",
                            }}
                          >
                            {formatBytes(bucket.sizeBytes)}
                          </Text>
                        </View>
                        <View
                          style={{
                            height: 5,
                            borderRadius: 3,
                            backgroundColor: theme.colors.surface2,
                            overflow: "hidden",
                          }}
                        >
                          <View
                            style={{
                              width: `${ratio}%`,
                              height: "100%",
                              borderRadius: 3,
                              backgroundColor:
                                bucket.category === "database"
                                  ? theme.colors.accent
                                  : bucket.category === "attachments"
                                    ? theme.colors.statusWarning
                                    : theme.colors.foregroundMuted,
                            }}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>

              {/* Orphan Files */}
              <View
                style={{
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    flexDirection: layout.compact ? "column" : "row",
                    justifyContent: "space-between",
                    alignItems: layout.compact ? "flex-start" : "center",
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    gap: 10,
                    borderBottomWidth: snapshot.orphanFiles.length > 0 ? 1 : 0,
                    borderBottomColor: theme.colors.border,
                  }}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text
                      style={{
                        color: theme.colors.foreground,
                        fontSize: theme.fontSize?.base ?? 14,
                        fontWeight: "600",
                      }}
                    >
                      {t("orphanFilesTitle")}{" "}
                      <Text style={{ color: theme.colors.foregroundMuted, fontWeight: "400" }}>
                        · {snapshot.orphanFiles.length} · {formatBytes(summary.orphanFilesBytes)}
                      </Text>
                    </Text>
                    <Text
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: theme.fontSize?.sm ?? 12,
                      }}
                    >
                      {t("orphanFilesDesc")}
                    </Text>
                  </View>

                  {snapshot.orphanFiles.length > 0 ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <ActionButton
                        label={allOrphansSelected ? t("clearSelection") : t("selectAllVisible")}
                        variant="ghost"
                        compact
                        onPress={() => {
                          if (allOrphansSelected) {
                            setSelectedOrphanPaths(new Set());
                          } else {
                            setSelectedOrphanPaths(new Set(snapshot.orphanFiles.map((f) => f.path)));
                          }
                        }}
                        theme={theme}
                      />
                      <ActionButton
                        label={t("cleanSelectedOrphans", { count: selectedOrphanPaths.size })}
                        icon="Trash2"
                        variant={selectedOrphanPaths.size > 0 ? "danger-solid" : "danger"}
                        compact
                        disabled={selectedOrphanPaths.size === 0 || orphanCleanMutation.isPending}
                        onPress={() => orphanCleanMutation.mutate(Array.from(selectedOrphanPaths))}
                        theme={theme}
                      />
                    </View>
                  ) : null}
                </View>

                {snapshot.orphanFiles.length === 0 ? (
                  <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
                    <Text
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: theme.fontSize?.sm ?? 12,
                      }}
                    >
                      {t("noOrphanFiles")}
                    </Text>
                  </View>
                ) : (
                  <View>
                    {visibleOrphans.map((file, idx) => {
                      const checked = selectedOrphanPaths.has(file.path);
                      const isLast = idx === visibleOrphans.length - 1 && hiddenOrphanCount === 0;
                      return (
                        <Pressable
                          key={file.id}
                          onPress={() => toggleOrphanSelection(file.path)}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            paddingHorizontal: 16,
                            paddingVertical: 9,
                            borderBottomWidth: isLast ? 0 : 1,
                            borderBottomColor: theme.colors.border,
                            backgroundColor: checked ? theme.colors.surface2 : "transparent",
                          }}
                        >
                          <Checkbox
                            checked={checked}
                            onToggle={() => toggleOrphanSelection(file.path)}
                            theme={theme}
                          />
                          <Text
                            style={{
                              flex: 1,
                              color: theme.colors.foreground,
                              fontSize: theme.fontSize?.sm ?? 12,
                            }}
                            numberOfLines={1}
                          >
                            {file.name}
                          </Text>
                          <PillBadge label={file.bucket} tone="muted" theme={theme} />
                          <Text
                            style={{
                              color: theme.colors.foregroundMuted,
                              fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                            }}
                          >
                            {formatRelativeTime(file.modifiedAt, locale)} ·{" "}
                            {formatBytes(file.sizeBytes)}
                          </Text>
                        </Pressable>
                      );
                    })}

                    {hiddenOrphanCount > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setShowAllOrphans(true)}
                        style={({ pressed }) => ({
                          paddingVertical: 10,
                          alignItems: "center",
                          opacity: pressed ? 0.7 : 1,
                        })}
                      >
                        <Text
                          style={{
                            color: theme.colors.accent,
                            fontSize: theme.fontSize?.sm ?? 12,
                            fontWeight: "500",
                          }}
                        >
                          {t("showMoreOrphans", { count: hiddenOrphanCount })}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Dry-Run Confirm Modal */}
      <ConfirmCleanupModal
        request={confirmRequest}
        executing={cleanupMutation.isPending}
        onClose={() => setConfirmRequest(null)}
        onConfirm={(opts) => cleanupMutation.mutate(opts)}
        theme={theme}
      />

      {/* Agent Preview Modal */}
      <AgentPreviewModal
        agent={previewAgent}
        onClose={() => setPreviewAgent(null)}
        onRequestDelete={(agent) => openConfirmFor([agent.id], [])}
        theme={theme}
      />
    </View>
  );
}
