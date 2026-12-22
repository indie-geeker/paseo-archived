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
import { formatBytes, formatRelativeTime, shortenHomePath } from "../shared/format";
import {
  ActionButton,
  AgentPreviewModal,
  Checkbox,
  ConfirmCleanupModal,
  type ConfirmCleanupRequest,
  FilterChip,
  KpiCard,
  PillBadge,
} from "./components";
import { messages } from "./i18n";

type VaultTab = "empty" | "agents" | "archived_workspaces" | "disk";
type AgentStatusFilter = "archived" | "closed" | "all";
type AgentSortKey = "recent" | "size" | "rows";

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

  const renderWorkspaceCard = (ws: WorkspaceRecord, mode: "empty" | "quiet" | "archived") => {
    const deletableAgentsInWs = ws.agents.filter((a) => !a.isRunning);
    const archivedAgentsInWs = ws.agents.filter((a) => a.isArchived);

    return (
      <View
        key={ws.workspaceId}
        style={{
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          padding: layout.compact ? 12 : 14,
          gap: 10,
        }}
      >
        <View
          style={{
            flexDirection: layout.compact ? "column" : "row",
            justifyContent: "space-between",
            alignItems: layout.compact ? "flex-start" : "center",
            gap: 8,
          }}
        >
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              {ws.projectName ? (
                <PillBadge label={ws.projectName} tone="accent" theme={theme} />
              ) : null}
              {mode === "empty" ? (
                <PillBadge label={t("badgeEmpty")} tone="warning" theme={theme} />
              ) : mode === "quiet" ? (
                <PillBadge label={t("badgeQuiet")} tone="muted" theme={theme} />
              ) : (
                <PillBadge label={t("badgeArchived")} tone="muted" theme={theme} />
              )}
              {ws.isPaseoOwnedWorktree ? (
                <PillBadge label={t("badgeWorktree")} tone="warning" theme={theme} />
              ) : null}
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                }}
              >
                {ws.workspaceId} · {formatRelativeTime(ws.lastActivityAt ?? ws.updatedAt, locale)}
              </Text>
            </View>
            <Text
              style={{
                color: theme.colors.foreground,
                fontSize: theme.fontSize?.base ?? 14,
                fontWeight: "700",
              }}
            >
              {ws.title}
            </Text>
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: theme.fontSize?.sm ?? 12,
              }}
              numberOfLines={1}
            >
              {shortenHomePath(ws.cwd)}
              {ws.branch ? ` (${ws.branch})` : ""} ·{" "}
              {t("paseoSizeLabel", { size: formatBytes(ws.estimatedBytes) })}
              {ws.providerTotalBytes > 0
                ? ` · ${t("providerFilesLabel", { size: formatBytes(ws.providerTotalBytes) })}`
                : ""}
            </Text>
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {mode !== "archived" && navigation?.openWorkspace ? (
              <ActionButton
                label={t("openWorkspaceBtn")}
                icon="ExternalLink"
                compact
                onPress={() => navigation.openWorkspace({ workspaceId: ws.workspaceId })}
                theme={theme}
              />
            ) : null}
            {mode !== "archived" && ws.agents.length > 0 ? (
              <ActionButton
                label={t("archiveOnlyBtn")}
                icon="Archive"
                compact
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
                variant={ws.agents.length === 0 ? "primary" : "danger"}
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

        {/* Embedded agents list so dual Workspace vs Agent titles are crystal clear */}
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingTop: 8,
            gap: 6,
          }}
        >
          {ws.agents.length === 0 ? (
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: theme.fontSize?.sm ?? 12,
                fontStyle: "italic",
              }}
            >
              {t("noAgentsInside")}
            </Text>
          ) : (
            ws.agents.map((agent) => (
              <View
                key={agent.id}
                style={{
                  flexDirection: layout.compact ? "column" : "row",
                  alignItems: layout.compact ? "flex-start" : "center",
                  justifyContent: "space-between",
                  gap: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 8,
                  backgroundColor: theme.colors.surface2,
                }}
              >
                <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <ProviderIcon provider={agent.provider} size={15} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      style={{
                        color: theme.colors.foreground,
                        fontSize: theme.fontSize?.sm ?? 12,
                        fontWeight: "600",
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
                      {agent.shortId} · {agent.provider}
                      {agent.model ? `/${agent.model}` : ""} ·{" "}
                      {t("rowsLabel", { count: agent.timelineRows })} ·{" "}
                      {formatBytes(agent.jsonSizeBytes + agent.timelineEstimatedBytes)}
                      {agent.providerTotalBytes > 0
                        ? ` · ${t("providerFilesLabel", { size: formatBytes(agent.providerTotalBytes) })}`
                        : ""}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <PillBadge
                    label={
                      agent.isArchived
                        ? t("badgeArchived")
                        : agent.isRunning
                          ? t("badgeRunning")
                          : agent.status === "idle"
                            ? t("badgeIdle")
                            : t("badgeClosed")
                    }
                    tone={
                      agent.isRunning ? "success" : agent.isArchived ? "warning" : "muted"
                    }
                    theme={theme}
                  />
                  <ActionButton
                    label={t("previewBtn")}
                    icon="Eye"
                    compact
                    onPress={() => setPreviewAgent(agent)}
                    theme={theme}
                  />
                  {!agent.isRunning ? (
                    <ActionButton
                      label={t("deleteBtn")}
                      icon="Trash2"
                      variant="danger"
                      compact
                      onPress={() => openConfirmFor([agent.id], [])}
                      theme={theme}
                    />
                  ) : null}
                </View>
              </View>
            ))
          )}
        </View>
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
  const selectedAgentList = snapshot.agents.filter((a) => selectedAgentIds.has(a.id));
  const selectedEstBytes = selectedAgentList.reduce(
    (acc, a) => acc + a.jsonSizeBytes + a.timelineEstimatedBytes,
    0,
  );
  const deletableEmptyWorkspaces = emptyWorkspaces.filter(
    (w) => w.cwd !== `${snapshot.paseoHome}-chat` && w.displayName !== ".paseo-chat",
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: layout.compact ? 14 : 22,
          gap: 16,
        }}
      >
        {/* Header */}
        <View
          style={{
            flexDirection: layout.compact ? "column" : "row",
            justifyContent: "space-between",
            alignItems: layout.compact ? "flex-start" : "center",
            gap: 10,
          }}
        >
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name="Archive" size={20} color={theme.colors.accent} />
              <Text
                style={{
                  color: theme.colors.foreground,
                  fontSize: theme.fontSize?.xl ?? 20,
                  fontWeight: "700",
                }}
              >
                {t("pluginName")}
              </Text>
            </View>
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: theme.fontSize?.sm ?? 12,
              }}
            >
              {t("pluginSubtitle")}
            </Text>
          </View>

          <View style={{ flexDirection: "row", gap: 8 }}>
            <ActionButton
              label={inventoryQuery.isFetching ? t("refreshing") : t("refresh")}
              icon="RefreshCw"
              disabled={inventoryQuery.isFetching}
              onPress={() => void refreshInventory()}
              theme={theme}
            />
          </View>
        </View>

        {/* KPI Cards */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <KpiCard
            label={t("kpiEmpty")}
            value={String(summary.emptyActiveWorkspaces)}
            sublabel={
              summary.quietActiveWorkspaces > 0
                ? `${t("kpiEmptySub")} · +${summary.quietActiveWorkspaces} ${t("badgeQuiet")}`
                : t("kpiEmptySub")
            }
            icon="FolderX"
            tone={summary.emptyActiveWorkspaces > 0 ? "warning" : "success"}
            active={activeTab === "empty"}
            onPress={() => setActiveTab("empty")}
            theme={theme}
            compact={layout.compact}
          />
          <KpiCard
            label={t("kpiArchivedAgents")}
            value={String(summary.archivedAgents)}
            sublabel={`${formatBytes(summary.archivedAgentsEstimatedBytes)} / ${summary.totalAgents} total`}
            icon="MessageSquareOff"
            tone={summary.archivedAgents > 0 ? "accent" : "muted"}
            active={activeTab === "agents"}
            onPress={() => {
              setStatusFilter("archived");
              setActiveTab("agents");
            }}
            theme={theme}
            compact={layout.compact}
          />
          <KpiCard
            label={t("kpiArchivedWs")}
            value={String(summary.archivedWorkspaces)}
            sublabel={`${summary.activeWorkspaces} active`}
            icon="Archive"
            tone="muted"
            active={activeTab === "archived_workspaces"}
            onPress={() => setActiveTab("archived_workspaces")}
            theme={theme}
            compact={layout.compact}
          />
          <KpiCard
            label={t("kpiDisk")}
            value={formatBytes(summary.totalPaseoDataBytes)}
            sublabel={`DB ${formatBytes(summary.paseoDbBytes)} · ${summary.orphanFileCount} orphans`}
            icon="HardDrive"
            tone={summary.orphanFileCount > 0 ? "warning" : "muted"}
            active={activeTab === "disk"}
            onPress={() => setActiveTab("disk")}
            theme={theme}
            compact={layout.compact}
          />
        </View>

        {/* Tabs */}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 8,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
            paddingBottom: 10,
          }}
        >
          {(
            [
              {
                id: "empty",
                label: `${t("tabEmpty")} (${summary.emptyActiveWorkspaces + summary.quietActiveWorkspaces})`,
              },
              {
                id: "agents",
                label: `${t("tabAgents")} (${summary.archivedAgents}/${summary.totalAgents})`,
              },
              {
                id: "archived_workspaces",
                label: `${t("tabArchivedWorkspaces")} (${summary.archivedWorkspaces})`,
              },
              {
                id: "disk",
                label: `${t("tabDisk")} (${summary.orphanFileCount})`,
              },
            ] as const
          ).map((tab) => (
            <FilterChip
              key={tab.id}
              label={tab.label}
              active={activeTab === tab.id}
              onPress={() => setActiveTab(tab.id)}
              theme={theme}
            />
          ))}
        </View>

        {/* Search & Project Filter (shown for non-disk tabs) */}
        {activeTab !== "disk" ? (
          <View style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                paddingHorizontal: 10,
                paddingVertical: 6,
              }}
            >
              <Icon name="Search" size={15} color={theme.colors.foregroundMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={t("searchPlaceholder")}
                placeholderTextColor={theme.colors.foregroundMuted}
                style={{
                  flex: 1,
                  color: theme.colors.foreground,
                  fontSize: theme.fontSize?.base ?? 13,
                  paddingVertical: 2,
                }}
              />
              {searchQuery ? (
                <Pressable onPress={() => setSearchQuery("")}>
                  <Icon name="X" size={14} color={theme.colors.foregroundMuted} />
                </Pressable>
              ) : null}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <FilterChip
                label={t("allProjects")}
                active={selectedProjectId === "all"}
                onPress={() => setSelectedProjectId("all")}
                theme={theme}
              />
              {snapshot.projects.map((p) => (
                <FilterChip
                  key={p.id}
                  label={p.name}
                  active={selectedProjectId === p.id}
                  onPress={() => setSelectedProjectId(p.id)}
                  theme={theme}
                />
              ))}
            </View>
          </View>
        ) : null}

        {/* TAB 1: EMPTY & QUIET WORKSPACES */}
        {activeTab === "empty" ? (
          <View style={{ gap: 14 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <Text
                style={{
                  color: theme.colors.foreground,
                  fontSize: theme.fontSize?.base ?? 14,
                  fontWeight: "700",
                }}
              >
                {t("emptyWorkspacesSection")} ({emptyWorkspaces.length})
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

            {emptyWorkspaces.length === 0 && quietWorkspaces.length === 0 ? (
              <View
                style={{
                  padding: 28,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <Icon name="CheckCircle2" size={24} color={theme.colors.statusSuccess} />
                <Text style={{ color: theme.colors.foregroundMuted }}>
                  {t("noEmptyWorkspaces")}
                </Text>
              </View>
            ) : null}

            {emptyWorkspaces.map((ws) => renderWorkspaceCard(ws, "empty"))}

            {quietWorkspaces.length > 0 ? (
              <View style={{ gap: 10, paddingTop: 6 }}>
                <Text
                  style={{
                    color: theme.colors.foreground,
                    fontSize: theme.fontSize?.base ?? 14,
                    fontWeight: "700",
                  }}
                >
                  {t("quietWorkspacesSection")} ({quietWorkspaces.length})
                </Text>
                {quietWorkspaces.map((ws) => renderWorkspaceCard(ws, "quiet"))}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* TAB 2: AGENTS */}
        {activeTab === "agents" ? (
          <View style={{ gap: 12 }}>
            {/* Status, Provider, Sort controls */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <FilterChip
                  label={`${t("filterArchived")} (${summary.archivedAgents})`}
                  active={statusFilter === "archived"}
                  onPress={() => setStatusFilter("archived")}
                  theme={theme}
                />
                <FilterChip
                  label={t("filterClosed")}
                  active={statusFilter === "closed"}
                  onPress={() => setStatusFilter("closed")}
                  theme={theme}
                />
                <FilterChip
                  label={`${t("filterAll")} (${summary.totalAgents})`}
                  active={statusFilter === "all"}
                  onPress={() => setStatusFilter("all")}
                  theme={theme}
                />
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <FilterChip
                  label={t("sortRecent")}
                  active={sortBy === "recent"}
                  onPress={() => setSortBy("recent")}
                  theme={theme}
                />
                <FilterChip
                  label={t("sortSize")}
                  active={sortBy === "size"}
                  onPress={() => setSortBy("size")}
                  theme={theme}
                />
                <FilterChip
                  label={t("sortRows")}
                  active={sortBy === "rows"}
                  onPress={() => setSortBy("rows")}
                  theme={theme}
                />
              </View>
            </View>

            {/* Provider filter */}
            {snapshot.providers.length > 1 ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <FilterChip
                  label={t("allProviders")}
                  active={selectedProvider === "all"}
                  onPress={() => setSelectedProvider("all")}
                  theme={theme}
                />
                {snapshot.providers.map((prov) => (
                  <FilterChip
                    key={prov}
                    label={prov}
                    active={selectedProvider === prov}
                    onPress={() => setSelectedProvider(prov)}
                    theme={theme}
                  />
                ))}
              </View>
            ) : null}

            {/* Batch selection bar */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor:
                  selectedAgentIds.size > 0 ? theme.colors.accent : theme.colors.border,
                backgroundColor: theme.colors.surface1,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <ActionButton
                  label={t("selectAllVisible")}
                  compact
                  onPress={() => {
                    const next = new Set(selectedAgentIds);
                    for (const a of filteredAgents) {
                      if (!a.isRunning) next.add(a.id);
                    }
                    setSelectedAgentIds(next);
                  }}
                  theme={theme}
                />
                {selectedAgentIds.size > 0 ? (
                  <ActionButton
                    label={t("clearSelection")}
                    variant="ghost"
                    compact
                    onPress={() => setSelectedAgentIds(new Set())}
                    theme={theme}
                  />
                ) : null}
                <Text
                  style={{
                    color: theme.colors.foregroundMuted,
                    fontSize: theme.fontSize?.sm ?? 12,
                  }}
                >
                  {t("selectedCount", { count: selectedAgentIds.size })}
                  {selectedAgentIds.size > 0 ? ` · ~${formatBytes(selectedEstBytes)}` : ""}
                </Text>
              </View>

              <ActionButton
                label={t("batchDeleteBtn")}
                icon="Trash2"
                variant="danger"
                compact
                disabled={selectedAgentIds.size === 0}
                onPress={() => openConfirmFor(Array.from(selectedAgentIds), [])}
                theme={theme}
              />
            </View>

            {/* Agent rows */}
            {filteredAgents.length === 0 ? (
              <View
                style={{
                  padding: 28,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: theme.colors.foregroundMuted }}>{t("noAgentsFound")}</Text>
              </View>
            ) : (
              filteredAgents.map((agent) => {
                const checked = selectedAgentIds.has(agent.id);
                return (
                  <View
                    key={agent.id}
                    style={{
                      flexDirection: layout.compact ? "column" : "row",
                      alignItems: layout.compact ? "flex-start" : "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: 12,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: checked ? theme.colors.accent : theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                    }}
                  >
                    <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                      <View style={{ paddingTop: 2 }}>
                        <Checkbox
                          checked={checked}
                          disabled={agent.isRunning}
                          onToggle={() => toggleAgentSelection(agent.id)}
                          theme={theme}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <ProviderIcon provider={agent.provider} size={15} />
                          {agent.projectName ? (
                            <PillBadge label={agent.projectName} tone="accent" theme={theme} />
                          ) : null}
                          <PillBadge
                            label={
                              agent.isArchived
                                ? t("badgeArchived")
                                : agent.isRunning
                                  ? t("badgeRunning")
                                  : agent.status === "idle"
                                    ? t("badgeIdle")
                                    : t("badgeClosed")
                            }
                            tone={
                              agent.isRunning ? "success" : agent.isArchived ? "warning" : "muted"
                            }
                            theme={theme}
                          />
                          <Text
                            style={{
                              color: theme.colors.foregroundMuted,
                              fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                            }}
                          >
                            {agent.shortId} · {formatRelativeTime(agent.lastActivityAt, locale)}
                          </Text>
                        </View>
                        <Text
                          style={{
                            color: theme.colors.foreground,
                            fontSize: theme.fontSize?.base ?? 14,
                            fontWeight: "600",
                          }}
                          numberOfLines={2}
                        >
                          {agent.title}
                        </Text>
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: theme.fontSize?.sm ?? 12,
                          }}
                          numberOfLines={1}
                        >
                          {t("workspaceLabel")}: {agent.workspaceName ?? "—"}
                          {agent.workspaceArchived ? ` (${t("badgeArchived")})` : ""} ·{" "}
                          {t("rowsLabel", { count: agent.timelineRows })} ·{" "}
                          {t("paseoSizeLabel", {
                            size: formatBytes(agent.jsonSizeBytes + agent.timelineEstimatedBytes),
                          })}
                          {agent.providerTotalBytes > 0
                            ? ` · ${t("providerFilesLabel", { size: formatBytes(agent.providerTotalBytes) })}`
                            : ""}
                        </Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      <ActionButton
                        label={t("previewBtn")}
                        icon="Eye"
                        compact
                        onPress={() => setPreviewAgent(agent)}
                        theme={theme}
                      />
                      {!agent.isArchived && !agent.isRunning ? (
                        <ActionButton
                          label={t("archiveBtn")}
                          icon="Archive"
                          compact
                          disabled={archiveAgentMutation.isPending}
                          onPress={() => archiveAgentMutation.mutate(agent.id)}
                          theme={theme}
                        />
                      ) : null}
                      {!agent.isRunning ? (
                        <ActionButton
                          label={t("deleteBtn")}
                          icon="Trash2"
                          variant="danger"
                          compact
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
                alignItems: "flex-start",
                gap: 8,
                padding: 12,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
              }}
            >
              <Icon name="Info" size={16} color={theme.colors.accent} />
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
                  padding: 28,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: theme.colors.foregroundMuted }}>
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
            {/* Disk breakdown */}
            <View
              style={{
                padding: 14,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                gap: 10,
              }}
            >
              <Text
                style={{
                  color: theme.colors.foreground,
                  fontSize: theme.fontSize?.base ?? 14,
                  fontWeight: "700",
                }}
              >
                {t("diskBreakdownTitle")} ({formatBytes(summary.totalPaseoDataBytes)})
              </Text>
              {snapshot.diskBuckets.map((bucket) => {
                const ratio = Math.max(2, Math.round((bucket.sizeBytes / maxBucketBytes) * 100));
                return (
                  <View key={bucket.id} style={{ gap: 4 }}>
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
                          fontWeight: "500",
                        }}
                      >
                        {bucket.label} ({bucket.fileCount})
                      </Text>
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: theme.fontSize?.sm ?? 12,
                          fontWeight: "600",
                        }}
                      >
                        {formatBytes(bucket.sizeBytes)}
                      </Text>
                    </View>
                    <View
                      style={{
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: theme.colors.surface2,
                        overflow: "hidden",
                      }}
                    >
                      <View
                        style={{
                          width: `${ratio}%`,
                          height: "100%",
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

            {/* SQLite Maintenance */}
            <View
              style={{
                padding: 14,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                gap: 10,
              }}
            >
              <View
                style={{
                  flexDirection: layout.compact ? "column" : "row",
                  justifyContent: "space-between",
                  alignItems: layout.compact ? "flex-start" : "center",
                  gap: 10,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: theme.fontSize?.base ?? 14,
                      fontWeight: "700",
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
                    }}
                  >
                    DB: {formatBytes(summary.paseoDbBytes)} · WAL:{" "}
                    {formatBytes(summary.paseoDbWalBytes)} ·{" "}
                    {t("orphanScopesLabel", { count: summary.orphanTimelineScopes })}
                  </Text>
                </View>

                <ActionButton
                  label={vacuumMutation.isPending ? t("vacuumRunning") : t("vacuumBtn")}
                  icon="Database"
                  variant="primary"
                  disabled={vacuumMutation.isPending || !snapshot.sqliteAvailable}
                  onPress={() => vacuumMutation.mutate()}
                  theme={theme}
                />
              </View>
            </View>

            {/* Orphan Attachments & Artifacts */}
            <View
              style={{
                padding: 14,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                gap: 10,
              }}
            >
              <View
                style={{
                  flexDirection: layout.compact ? "column" : "row",
                  justifyContent: "space-between",
                  alignItems: layout.compact ? "flex-start" : "center",
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: theme.fontSize?.base ?? 14,
                      fontWeight: "700",
                    }}
                  >
                    {t("orphanFilesTitle")} ({snapshot.orphanFiles.length} ·{" "}
                    {formatBytes(summary.orphanFilesBytes)})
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
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    <ActionButton
                      label={t("selectAllVisible")}
                      compact
                      onPress={() =>
                        setSelectedOrphanPaths(new Set(snapshot.orphanFiles.map((f) => f.path)))
                      }
                      theme={theme}
                    />
                    <ActionButton
                      label={t("cleanSelectedOrphans", { count: selectedOrphanPaths.size })}
                      icon="Trash2"
                      variant="danger"
                      compact
                      disabled={selectedOrphanPaths.size === 0 || orphanCleanMutation.isPending}
                      onPress={() =>
                        orphanCleanMutation.mutate(Array.from(selectedOrphanPaths))
                      }
                      theme={theme}
                    />
                  </View>
                ) : null}
              </View>

              {snapshot.orphanFiles.length === 0 ? (
                <Text
                  style={{
                    color: theme.colors.foregroundMuted,
                    fontSize: theme.fontSize?.sm ?? 12,
                  }}
                >
                  {t("noOrphanFiles")}
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {snapshot.orphanFiles.slice(0, 60).map((file) => {
                    const checked = selectedOrphanPaths.has(file.path);
                    return (
                      <Pressable
                        key={file.id}
                        onPress={() => toggleOrphanSelection(file.path)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: 8,
                          backgroundColor: theme.colors.surface2,
                        }}
                      >
                        <Checkbox
                          checked={checked}
                          onToggle={() => toggleOrphanSelection(file.path)}
                          theme={theme}
                        />
                        <PillBadge label={file.bucket} tone="muted" theme={theme} />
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
                </View>
              )}
            </View>
          </View>
        ) : null}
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
