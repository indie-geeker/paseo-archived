import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useTranslation } from "@getpaseo/plugin/client";
import {
  AgentChat,
  Icon,
  Loading,
  Modal,
  ProviderIcon,
  ScrollView,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  getAgentPreviewRpc,
  previewCleanupRpc,
  type AgentRecord,
  type DeletePreviewOutput,
} from "../shared/contracts";
import { formatBytes, formatRelativeTime, shortenHomePath } from "../shared/format";
import { messages } from "./i18n";

export type BadgeTone = "muted" | "accent" | "success" | "warning" | "danger";

export function PillBadge({
  label,
  tone = "muted",
  theme,
}: {
  label: string;
  tone?: BadgeTone;
  theme: PluginTheme;
}) {
  const colorMap: Record<BadgeTone, { bg: string; fg: string; border: string }> = {
    muted: {
      bg: theme.colors.surface2,
      fg: theme.colors.foregroundMuted,
      border: theme.colors.border,
    },
    accent: {
      bg: theme.colors.surface2,
      fg: theme.colors.accent,
      border: theme.colors.accent,
    },
    success: {
      bg: theme.colors.surface2,
      fg: theme.colors.statusSuccess,
      border: theme.colors.statusSuccess,
    },
    warning: {
      bg: theme.colors.surface2,
      fg: theme.colors.statusWarning,
      border: theme.colors.statusWarning,
    },
    danger: {
      bg: theme.colors.surface2,
      fg: theme.colors.statusDanger,
      border: theme.colors.statusDanger,
    },
  };
  const palette = colorMap[tone];

  return (
    <View
      style={{
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: palette.border,
        backgroundColor: palette.bg,
      }}
    >
      <Text
        style={{
          color: palette.fg,
          fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
          fontWeight: "600",
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

export function ActionButton({
  label,
  icon,
  variant = "secondary",
  disabled = false,
  compact = false,
  onPress,
  theme,
}: {
  label: string;
  icon?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  disabled?: boolean;
  compact?: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  const bg =
    variant === "primary"
      ? theme.colors.accent
      : variant === "danger"
        ? theme.colors.statusDanger
        : variant === "ghost"
          ? "transparent"
          : theme.colors.surface2;
  const fg =
    variant === "primary" || variant === "danger"
      ? theme.colors.accentForeground
      : theme.colors.foreground;
  const borderColor =
    variant === "primary"
      ? theme.colors.accent
      : variant === "danger"
        ? theme.colors.statusDanger
        : variant === "ghost"
          ? "transparent"
          : theme.colors.border;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: compact ? 8 : 12,
        paddingVertical: compact ? 5 : 7,
        borderRadius: 8,
        borderWidth: 1,
        borderColor,
        backgroundColor: bg,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={compact ? 13 : 14} color={fg} /> : null}
      <Text
        style={{
          color: fg,
          fontSize: compact ? (theme.fontSize?.sm ?? 12) : (theme.fontSize?.base ?? 13),
          fontWeight: "600",
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function FilterChip({
  label,
  active,
  onPress,
  theme,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? theme.colors.accent : theme.colors.surface1,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text
        style={{
          color: active ? theme.colors.accentForeground : theme.colors.foreground,
          fontSize: theme.fontSize?.sm ?? 12,
          fontWeight: active ? "600" : "500",
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Checkbox({
  checked,
  disabled,
  onToggle,
  theme,
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  theme: PluginTheme;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onToggle}
      style={{
        width: 18,
        height: 18,
        borderRadius: 5,
        borderWidth: 1.5,
        borderColor: checked ? theme.colors.accent : theme.colors.border,
        backgroundColor: checked ? theme.colors.accent : theme.colors.surface0,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.35 : 1,
      }}
    >
      {checked ? <Icon name="Check" size={12} color={theme.colors.accentForeground} /> : null}
    </Pressable>
  );
}

export function KpiCard({
  label,
  value,
  sublabel,
  icon,
  tone = "muted",
  active,
  onPress,
  theme,
  compact,
}: {
  label: string;
  value: string;
  sublabel?: string;
  icon: string;
  tone?: BadgeTone;
  active?: boolean;
  onPress: () => void;
  theme: PluginTheme;
  compact: boolean;
}) {
  const accentColor =
    tone === "warning"
      ? theme.colors.statusWarning
      : tone === "danger"
        ? theme.colors.statusDanger
        : tone === "success"
          ? theme.colors.statusSuccess
          : theme.colors.accent;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flex: compact ? undefined : 1,
        minWidth: compact ? "47%" : 150,
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: theme.colors.surface1,
        gap: 4,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: theme.fontSize?.sm ?? 12,
            fontWeight: "500",
          }}
          numberOfLines={1}
        >
          {label}
        </Text>
        <Icon name={icon} size={15} color={accentColor} />
      </View>
      <Text
        style={{
          color: theme.colors.foreground,
          fontSize: theme.fontSize?.xl ?? 20,
          fontWeight: "700",
        }}
        numberOfLines={1}
      >
        {value}
      </Text>
      {sublabel ? (
        <Text
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
          }}
          numberOfLines={1}
        >
          {sublabel}
        </Text>
      ) : null}
    </Pressable>
  );
}

export interface ConfirmCleanupRequest {
  agentIds: string[];
  workspaceIdsToArchive: string[];
  defaultIncludeProviderFiles: boolean;
  defaultDeleteMode: "trash" | "permanent";
}

export function ConfirmCleanupModal({
  request,
  executing,
  onClose,
  onConfirm,
  theme,
}: {
  request: ConfirmCleanupRequest | null;
  executing: boolean;
  onClose: () => void;
  onConfirm: (opts: {
    agentIds: string[];
    workspaceIdsToArchive: string[];
    includeProviderFiles: boolean;
    deleteMode: "trash" | "permanent";
    forceArchiveWorkspaces: boolean;
  }) => void;
  theme: PluginTheme;
}) {
  const { t } = useTranslation(messages);
  const previewRpc = useRpc(previewCleanupRpc);

  const [includeProviderFiles, setIncludeProviderFiles] = useState(
    request?.defaultIncludeProviderFiles ?? false,
  );
  const [deleteMode, setDeleteMode] = useState<"trash" | "permanent">(
    request?.defaultDeleteMode ?? "trash",
  );
  const [forceArchiveWorkspaces, setForceArchiveWorkspaces] = useState(false);
  const [archiveOrphanedParents, setArchiveOrphanedParents] = useState(true);

  useEffect(() => {
    if (request) {
      setIncludeProviderFiles(request.defaultIncludeProviderFiles);
      setDeleteMode(request.defaultDeleteMode);
      setForceArchiveWorkspaces(false);
      setArchiveOrphanedParents(true);
    }
  }, [request]);

  const previewQuery = useQuery<DeletePreviewOutput>({
    queryKey: [
      "vault-cleanup-preview",
      request?.agentIds.join(",") ?? "",
      request?.workspaceIdsToArchive.join(",") ?? "",
      includeProviderFiles,
      deleteMode,
    ],
    enabled: Boolean(request),
    queryFn: () =>
      previewRpc({
        agentIds: request?.agentIds ?? [],
        workspaceIdsToArchive: request?.workspaceIdsToArchive ?? [],
        includeProviderFiles,
        deleteMode,
      }),
  });

  const data = previewQuery.data;
  const hasAnyProviderFiles =
    (data?.deletableAgents.some((a) => a.providerFiles.length > 0) ?? false) ||
    (data?.providerPaths.length ?? 0) > 0;
  const effectiveWorkspacesToArchive = [
    ...(data?.workspacesToArchive ?? []),
    ...(archiveOrphanedParents ? (data?.orphanedParentWorkspaces ?? []) : []),
  ];
  const hasWorkspaceWarnings =
    effectiveWorkspacesToArchive.some((w) => w.warnings.length > 0);
  const nothingToDo =
    Boolean(data) &&
    data!.deletableAgents.length === 0 &&
    effectiveWorkspacesToArchive.length === 0;

  return (
    <Modal
      open={Boolean(request)}
      onOpenChange={(open) => {
        if (!open && !executing) onClose();
      }}
      title={t("confirmTitle")}
      icon={<Icon name="Trash2" size={18} color={theme.colors.statusDanger} />}
    >
      <Modal.Content>
        {previewQuery.isLoading ? (
          <View style={{ paddingVertical: 24, alignItems: "center", gap: 10 }}>
            <Loading />
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
              {t("confirmLoading")}
            </Text>
          </View>
        ) : previewQuery.error ? (
          <Text style={{ color: theme.colors.statusDanger, fontSize: theme.fontSize?.base ?? 14 }}>
            {String(previewQuery.error)}
          </Text>
        ) : data ? (
          <View style={{ gap: 14 }}>
            {data.deletableAgents.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text
                  style={{
                    color: theme.colors.foreground,
                    fontSize: theme.fontSize?.base ?? 14,
                    fontWeight: "600",
                  }}
                >
                  {t("confirmAgentsSection", { count: data.deletableAgents.length })}
                </Text>
                <View
                  style={{
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  {data.deletableAgents.slice(0, 12).map((agent) => (
                    <View key={agent.id} style={{ gap: 2 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <ProviderIcon provider={agent.provider} size={14} />
                        <Text
                          style={{
                            color: theme.colors.foreground,
                            fontSize: theme.fontSize?.sm ?? 12,
                            fontWeight: "600",
                            flex: 1,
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
                        >
                          {formatBytes(agent.estimatedBytes)}
                        </Text>
                      </View>
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                        }}
                        numberOfLines={1}
                      >
                        {shortenHomePath(agent.jsonPath)}
                      </Text>
                    </View>
                  ))}
                  {data.deletableAgents.length > 12 ? (
                    <Text
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: theme.fontSize?.sm ?? 12,
                      }}
                    >
                      +{data.deletableAgents.length - 12} more...
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}

            {data.workspacesToArchive.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text
                  style={{
                    color: theme.colors.foreground,
                    fontSize: theme.fontSize?.base ?? 14,
                    fontWeight: "600",
                  }}
                >
                  {t("confirmWorkspacesSection", { count: data.workspacesToArchive.length })}
                </Text>
                <View
                  style={{
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                    padding: 10,
                    gap: 6,
                  }}
                >
                  {data.workspacesToArchive.map((ws) => (
                    <View key={ws.workspaceId} style={{ gap: 2 }}>
                      <Text
                        style={{
                          color: theme.colors.foreground,
                          fontSize: theme.fontSize?.sm ?? 12,
                          fontWeight: "600",
                        }}
                        numberOfLines={1}
                      >
                        {ws.title} ({ws.workspaceId})
                      </Text>
                      {ws.warnings.map((w, idx) => (
                        <Text
                          key={idx}
                          style={{
                            color: theme.colors.statusWarning,
                            fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                          }}
                        >
                          • {w}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {data.orphanedParentWorkspaces.length > 0 ? (
              <View
                style={{
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.accent,
                  backgroundColor: theme.colors.surface1,
                  padding: 12,
                  gap: 8,
                }}
              >
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: archiveOrphanedParents }}
                  onPress={() => setArchiveOrphanedParents((v) => !v)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Checkbox
                    checked={archiveOrphanedParents}
                    onToggle={() => setArchiveOrphanedParents((v) => !v)}
                    theme={theme}
                  />
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: theme.fontSize?.sm ?? 12,
                      fontWeight: "600",
                      flex: 1,
                    }}
                  >
                    {t("confirmAutoArchiveEmptyParents", {
                      count: data.orphanedParentWorkspaces.length,
                    })}
                  </Text>
                </Pressable>
                {archiveOrphanedParents ? (
                  <View style={{ gap: 4, paddingLeft: 26 }}>
                    {data.orphanedParentWorkspaces.map((ws) => (
                      <Text
                        key={ws.workspaceId}
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                        }}
                        numberOfLines={1}
                      >
                        • {ws.title} ({ws.workspaceId})
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {data.skippedAgents.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text
                  style={{
                    color: theme.colors.statusWarning,
                    fontSize: theme.fontSize?.sm ?? 12,
                    fontWeight: "600",
                  }}
                >
                  {t("confirmSkippedSection", { count: data.skippedAgents.length })}
                </Text>
                <View
                  style={{
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.statusWarning,
                    backgroundColor: theme.colors.surface1,
                    padding: 10,
                    gap: 4,
                  }}
                >
                  {data.skippedAgents.map((s) => (
                    <Text
                      key={s.id}
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: theme.fontSize?.sm ?? 12,
                      }}
                    >
                      • {s.title} — {s.reason}
                    </Text>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Optional Provider local session files cleanup */}
            {data.deletableAgents.length > 0 ? (
              <View
                style={{
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  padding: 12,
                  gap: 10,
                }}
              >
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: includeProviderFiles }}
                  onPress={() => setIncludeProviderFiles((v) => !v)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Checkbox
                    checked={includeProviderFiles}
                    disabled={!hasAnyProviderFiles}
                    onToggle={() => setIncludeProviderFiles((v) => !v)}
                    theme={theme}
                  />
                  <Text
                    style={{
                      color: hasAnyProviderFiles
                        ? theme.colors.foreground
                        : theme.colors.foregroundMuted,
                      fontSize: theme.fontSize?.sm ?? 12,
                      fontWeight: "600",
                      flex: 1,
                    }}
                  >
                    {t("confirmProviderToggle")}
                  </Text>
                </Pressable>

                {!hasAnyProviderFiles ? (
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                    }}
                  >
                    {t("confirmProviderNone")}
                  </Text>
                ) : includeProviderFiles ? (
                  <View style={{ gap: 8 }}>
                    {data.providerPaths.slice(0, 8).map((pf) => (
                      <View
                        key={pf.path}
                        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                      >
                        <Icon
                          name={pf.kind === "directory" ? "Folder" : "FileText"}
                          size={12}
                          color={theme.colors.foregroundMuted}
                        />
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                            flex: 1,
                          }}
                          numberOfLines={1}
                        >
                          {shortenHomePath(pf.path)}
                        </Text>
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                          }}
                        >
                          {formatBytes(pf.sizeBytes)}
                        </Text>
                      </View>
                    ))}
                    <View style={{ gap: 6, paddingTop: 4 }}>
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                        }}
                      >
                        {t("confirmDeleteModeLabel")}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        <FilterChip
                          label={t("modeTrash")}
                          active={deleteMode === "trash"}
                          onPress={() => setDeleteMode("trash")}
                          theme={theme}
                        />
                        <FilterChip
                          label={t("modePermanent")}
                          active={deleteMode === "permanent"}
                          onPress={() => setDeleteMode("permanent")}
                          theme={theme}
                        />
                      </View>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {hasWorkspaceWarnings ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: forceArchiveWorkspaces }}
                onPress={() => setForceArchiveWorkspaces((v) => !v)}
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <Checkbox
                  checked={forceArchiveWorkspaces}
                  onToggle={() => setForceArchiveWorkspaces((v) => !v)}
                  theme={theme}
                />
                <Text
                  style={{
                    color: theme.colors.statusWarning,
                    fontSize: theme.fontSize?.sm ?? 12,
                    fontWeight: "600",
                  }}
                >
                  {t("forceArchiveLabel")}
                </Text>
              </Pressable>
            ) : null}

            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: theme.fontSize?.sm ?? 12,
              }}
            >
              {t("confirmReclaimEst", {
                paseo: formatBytes(data.estimatedPaseoBytes),
                provider: formatBytes(includeProviderFiles ? data.estimatedProviderBytes : 0),
              })}
            </Text>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <ActionButton
                label={t("cancel")}
                variant="secondary"
                disabled={executing}
                onPress={onClose}
                theme={theme}
              />
              <ActionButton
                label={executing ? t("confirmExecuting") : t("confirmExecute")}
                icon="Trash2"
                variant="danger"
                disabled={executing || nothingToDo}
                onPress={() => {
                  if (!request) return;
                  onConfirm({
                    agentIds: data.deletableAgents.map((a) => a.id),
                    workspaceIdsToArchive: effectiveWorkspacesToArchive.map((w) => w.workspaceId),
                    includeProviderFiles,
                    deleteMode,
                    forceArchiveWorkspaces,
                  });
                }}
                theme={theme}
              />
            </View>
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}

export function AgentPreviewModal({
  agent,
  onClose,
  onRequestDelete,
  theme,
}: {
  agent: AgentRecord | null;
  onClose: () => void;
  onRequestDelete: (agent: AgentRecord) => void;
  theme: PluginTheme;
}) {
  const { t, locale } = useTranslation(messages);
  const toast = useToast();
  const previewRpc = useRpc(getAgentPreviewRpc);
  const [subTab, setSubTab] = useState<"chat" | "files">("chat");

  const samplesQuery = useQuery({
    queryKey: ["vault-agent-samples", agent?.id ?? ""],
    enabled: Boolean(agent),
    queryFn: () => previewRpc({ agentId: agent!.id, limit: 12 }),
  });

  const hasNativeChat = typeof AgentChat === "function";

  return (
    <Modal
      open={Boolean(agent)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={agent ? agent.title : t("previewModalTitle")}
      icon={agent ? <ProviderIcon provider={agent.provider} size={18} /> : undefined}
    >
      <Modal.Content scrollable={false} style={{ height: 520 }}>
        {agent ? (
          <View style={{ flex: 1, minHeight: 0, padding: 16, gap: 12 }}>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", gap: 8 }}>
                <FilterChip
                  label={t("previewTabChat")}
                  active={subTab === "chat"}
                  onPress={() => setSubTab("chat")}
                  theme={theme}
                />
                <FilterChip
                  label={t("previewTabFiles")}
                  active={subTab === "files"}
                  onPress={() => setSubTab("files")}
                  theme={theme}
                />
              </View>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <ActionButton
                  label={t("copyId")}
                  icon="Copy"
                  compact
                  onPress={() => {
                    void copyText(agent.id).then(() => toast.show(t("copied")));
                  }}
                  theme={theme}
                />
                {!agent.isRunning ? (
                  <ActionButton
                    label={t("deleteBtn")}
                    icon="Trash2"
                    variant="danger"
                    compact
                    onPress={() => {
                      onClose();
                      onRequestDelete(agent);
                    }}
                    theme={theme}
                  />
                ) : null}
              </View>
            </View>

            {subTab === "chat" ? (
              hasNativeChat ? (
                <View
                  style={{
                    flex: 1,
                    minHeight: 0,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    overflow: "hidden",
                    backgroundColor: theme.colors.surface0,
                  }}
                >
                  <AgentChat agentId={agent.id} composer={false} />
                </View>
              ) : (
                <ScrollView style={{ flex: 1 }}>
                  <View style={{ gap: 8 }}>
                    {samplesQuery.isLoading ? (
                      <Loading />
                    ) : (samplesQuery.data?.samples.length ?? 0) === 0 ? (
                      <Text style={{ color: theme.colors.foregroundMuted }}>
                        {t("previewNoSamples")}
                      </Text>
                    ) : (
                      samplesQuery.data!.samples.map((row) => (
                        <View
                          key={row.seqStart}
                          style={{
                            padding: 10,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: theme.colors.border,
                            backgroundColor: theme.colors.surface1,
                            gap: 4,
                          }}
                        >
                          <Text
                            style={{
                              color: theme.colors.accent,
                              fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                              fontWeight: "600",
                            }}
                          >
                            #{row.seqStart} · {row.itemType}
                          </Text>
                          <Text
                            style={{
                              color: theme.colors.foreground,
                              fontSize: theme.fontSize?.sm ?? 12,
                            }}
                          >
                            {row.text}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                </ScrollView>
              )
            ) : (
              <ScrollView style={{ flex: 1 }}>
                <View style={{ gap: 10 }}>
                  <View
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                      gap: 6,
                    }}
                  >
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      Agent ID: {agent.id}
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      Workspace: {agent.workspaceName ?? "—"} ({agent.workspaceId ?? "—"})
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      Provider / Model: {agent.provider}
                      {agent.model ? ` / ${agent.model}` : ""}
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      Status: {agent.status} {agent.isArchived ? "(Archived)" : ""}
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      Last activity: {formatRelativeTime(agent.lastActivityAt, locale)}
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      JSON: {shortenHomePath(agent.jsonPath)} ({formatBytes(agent.jsonSizeBytes)})
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      SQLite timeline: {agent.timelineRows} rows (~
                      {formatBytes(agent.timelineEstimatedBytes)})
                    </Text>
                  </View>

                  <View
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                      gap: 6,
                    }}
                  >
                    <Text
                      style={{
                        color: theme.colors.foreground,
                        fontSize: theme.fontSize?.sm ?? 12,
                        fontWeight: "600",
                      }}
                    >
                      Provider Local Files ({agent.providerFiles.length})
                    </Text>
                    {agent.providerFiles.length === 0 ? (
                      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                        {t("confirmProviderNone")}
                      </Text>
                    ) : (
                      agent.providerFiles.map((pf) => (
                        <Text
                          key={pf.path}
                          style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}
                        >
                          • {shortenHomePath(pf.path)} ({formatBytes(pf.sizeBytes)})
                        </Text>
                      ))
                    )}
                  </View>
                </View>
              </ScrollView>
            )}
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}
