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
  dot = false,
  theme,
}: {
  label: string;
  tone?: BadgeTone;
  dot?: boolean;
  theme: PluginTheme;
}) {
  const dotColor =
    tone === "accent"
      ? theme.colors.accent
      : tone === "success"
        ? theme.colors.statusSuccess
        : tone === "warning"
          ? theme.colors.statusWarning
          : tone === "danger"
            ? theme.colors.statusDanger
            : theme.colors.foregroundMuted;

  const textColor =
    tone === "muted"
      ? theme.colors.foregroundMuted
      : tone === "accent"
        ? theme.colors.accent
        : dotColor;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
      }}
    >
      {dot ? (
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dotColor,
          }}
        />
      ) : null}
      <Text
        style={{
          color: textColor,
          fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
          fontWeight: "500",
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
  variant?: "primary" | "secondary" | "danger" | "danger-solid" | "ghost";
  disabled?: boolean;
  compact?: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  const bg =
    variant === "primary"
      ? theme.colors.accent
      : variant === "danger-solid"
        ? theme.colors.statusDanger
        : variant === "ghost"
          ? "transparent"
          : theme.colors.surface2;

  const fg =
    variant === "primary" || variant === "danger-solid"
      ? theme.colors.accentForeground
      : variant === "danger"
        ? theme.colors.statusDanger
        : variant === "ghost"
          ? theme.colors.foregroundMuted
          : theme.colors.foreground;

  const borderColor =
    variant === "primary"
      ? theme.colors.accent
      : variant === "danger-solid"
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
        gap: 5,
        paddingHorizontal: compact ? 9 : 12,
        paddingVertical: compact ? 5 : 7,
        borderRadius: 7,
        borderWidth: 1,
        borderColor,
        backgroundColor: bg,
        opacity: disabled ? 0.4 : pressed ? 0.72 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={compact ? 13 : 14} color={fg} /> : null}
      <Text
        style={{
          color: fg,
          fontSize: compact ? (theme.fontSize?.sm ?? 12) : (theme.fontSize?.base ?? 13),
          fontWeight: "500",
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  tone = "muted",
  disabled = false,
  onPress,
  theme,
}: {
  icon: string;
  label: string;
  tone?: "muted" | "danger";
  disabled?: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  const color = tone === "danger" ? theme.colors.statusDanger : theme.colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 28,
        height: 28,
        borderRadius: 6,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
        opacity: disabled ? 0.35 : pressed ? 0.85 : 1,
      })}
    >
      <Icon name={icon} size={14} color={color} />
    </Pressable>
  );
}

export function FilterChip({
  label,
  count,
  active,
  onPress,
  theme,
}: {
  label: string;
  count?: number;
  active: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? theme.colors.surface2 : "transparent",
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Text
        style={{
          color: active ? theme.colors.accent : theme.colors.foregroundMuted,
          fontSize: theme.fontSize?.sm ?? 12,
          fontWeight: active ? "600" : "500",
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
      {count !== undefined ? (
        <Text
          style={{
            color: active ? theme.colors.accent : theme.colors.foregroundMuted,
            fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
            opacity: active ? 0.9 : 0.7,
          }}
        >
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  theme,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  theme: PluginTheme;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        padding: 3,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        gap: 2,
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.value)}
            style={({ pressed }) => ({
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: active ? theme.colors.surface2 : "transparent",
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text
              style={{
                color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                fontSize: theme.fontSize?.sm ?? 12,
                fontWeight: active ? "600" : "500",
              }}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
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
        width: 17,
        height: 17,
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: checked ? theme.colors.accent : theme.colors.border,
        backgroundColor: checked ? theme.colors.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.35 : 1,
      }}
    >
      {checked ? <Icon name="Check" size={11} color={theme.colors.accentForeground} /> : null}
    </Pressable>
  );
}

export function NavSummaryCard({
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
  active: boolean;
  onPress: () => void;
  theme: PluginTheme;
  compact: boolean;
}) {
  const iconColor = active
    ? theme.colors.accent
    : tone === "warning"
      ? theme.colors.statusWarning
      : tone === "danger"
        ? theme.colors.statusDanger
        : tone === "success"
          ? theme.colors.statusSuccess
          : theme.colors.foregroundMuted;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: compact ? undefined : 1,
        minWidth: compact ? "47%" : 150,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? theme.colors.surface2 : theme.colors.surface1,
        overflow: "hidden",
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ paddingHorizontal: 14, paddingVertical: 11, gap: 4 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
          }}
        >
          <Text
            style={{
              color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
              fontSize: theme.fontSize?.sm ?? 12,
              fontWeight: active ? "600" : "500",
            }}
            numberOfLines={1}
          >
            {label}
          </Text>
          <Icon name={icon} size={14} color={iconColor} />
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
      </View>

      <View
        style={{
          height: 2,
          backgroundColor: active ? theme.colors.accent : "transparent",
        }}
      />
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
  const hasWorkspaceWarnings = effectiveWorkspacesToArchive.some((w) => w.warnings.length > 0);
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
                    fontSize: theme.fontSize?.sm ?? 13,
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
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    gap: 8,
                  }}
                >
                  {data.deletableAgents.slice(0, 10).map((agent) => (
                    <View key={agent.id} style={{ gap: 2 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <ProviderIcon provider={agent.provider} size={14} />
                        <Text
                          style={{
                            color: theme.colors.foreground,
                            fontSize: theme.fontSize?.sm ?? 12,
                            fontWeight: "500",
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
                          paddingLeft: 20,
                        }}
                        numberOfLines={1}
                      >
                        {shortenHomePath(agent.jsonPath)}
                      </Text>
                    </View>
                  ))}
                  {data.deletableAgents.length > 10 ? (
                    <Text
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: theme.fontSize?.sm ?? 12,
                      }}
                    >
                      {t("moreCount", { count: data.deletableAgents.length - 10 })}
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
                    fontSize: theme.fontSize?.sm ?? 13,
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
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    gap: 6,
                  }}
                >
                  {data.workspacesToArchive.map((ws) => (
                    <View key={ws.workspaceId} style={{ gap: 2 }}>
                      <Text
                        style={{
                          color: theme.colors.foreground,
                          fontSize: theme.fontSize?.sm ?? 12,
                          fontWeight: "500",
                        }}
                        numberOfLines={1}
                      >
                        {ws.title}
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
                  borderColor: theme.colors.border,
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
                      fontWeight: "500",
                      flex: 1,
                    }}
                  >
                    {t("confirmAutoArchiveEmptyParents", {
                      count: data.orphanedParentWorkspaces.length,
                    })}
                  </Text>
                </Pressable>
                {archiveOrphanedParents ? (
                  <View style={{ gap: 3, paddingLeft: 25 }}>
                    {data.orphanedParentWorkspaces.map((ws) => (
                      <Text
                        key={ws.workspaceId}
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
                        }}
                        numberOfLines={1}
                      >
                        • {ws.title}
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
                    borderColor: theme.colors.border,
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
                  onPress={() => {
                    if (hasAnyProviderFiles) setIncludeProviderFiles((v) => !v);
                  }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Checkbox
                    checked={includeProviderFiles && hasAnyProviderFiles}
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
                      fontWeight: "500",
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
                      paddingLeft: 25,
                    }}
                  >
                    {t("confirmProviderNone")}
                  </Text>
                ) : includeProviderFiles ? (
                  <View style={{ gap: 8, paddingLeft: 25 }}>
                    {data.providerPaths.slice(0, 6).map((pf) => (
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
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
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
                    fontWeight: "500",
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

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingTop: 4 }}>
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
                variant="danger-solid"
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

function MetadataRow({
  label,
  value,
  theme,
  last = false,
}: {
  label: string;
  value: string;
  theme: PluginTheme;
  last?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
        paddingVertical: 8,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: theme.colors.border,
      }}
    >
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: theme.fontSize?.sm ?? 12,
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          flex: 1,
          textAlign: "right",
          color: theme.colors.foreground,
          fontSize: theme.fontSize?.sm ?? 12,
        }}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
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

  useEffect(() => {
    if (agent) {
      setSubTab("chat");
    }
  }, [agent?.id]);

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
              <SegmentedControl
                value={subTab}
                onChange={setSubTab}
                options={[
                  { value: "chat", label: t("previewTabChat") },
                  { value: "files", label: t("previewTabFiles") },
                ]}
                theme={theme}
              />
              <View style={{ flexDirection: "row", gap: 6 }}>
                <ActionButton
                  label={t("copyId")}
                  icon="Copy"
                  variant="ghost"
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
                <View style={{ gap: 12 }}>
                  <View
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 4,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                    }}
                  >
                    <MetadataRow label={t("metaAgentId")} value={agent.id} theme={theme} />
                    <MetadataRow
                      label={t("metaWorkspace")}
                      value={`${agent.workspaceName ?? "—"} (${agent.workspaceId ?? "—"})`}
                      theme={theme}
                    />
                    <MetadataRow
                      label={t("metaProvider")}
                      value={`${agent.provider}${agent.model ? ` / ${agent.model}` : ""}`}
                      theme={theme}
                    />
                    <MetadataRow
                      label={t("metaStatus")}
                      value={`${agent.status}${agent.isArchived ? ` (${t("badgeArchived")})` : ""}`}
                      theme={theme}
                    />
                    <MetadataRow
                      label={t("metaLastActivity")}
                      value={formatRelativeTime(agent.lastActivityAt, locale)}
                      theme={theme}
                    />
                    <MetadataRow
                      label={t("metaJson")}
                      value={`${shortenHomePath(agent.jsonPath)} (${formatBytes(agent.jsonSizeBytes)})`}
                      theme={theme}
                    />
                    <MetadataRow
                      label={t("metaTimeline")}
                      value={`${t("rowsLabel", { count: agent.timelineRows })} (~${formatBytes(agent.timelineEstimatedBytes)})`}
                      theme={theme}
                      last
                    />
                  </View>

                  <View
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                      gap: 8,
                    }}
                  >
                    <Text
                      style={{
                        color: theme.colors.foreground,
                        fontSize: theme.fontSize?.sm ?? 12,
                        fontWeight: "600",
                      }}
                    >
                      {t("providerLocalFilesTitle", { count: agent.providerFiles.length })}
                    </Text>
                    {agent.providerFiles.length === 0 ? (
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: theme.fontSize?.sm ?? 12,
                        }}
                      >
                        {t("confirmProviderNone")}
                      </Text>
                    ) : (
                      agent.providerFiles.map((pf) => (
                        <View
                          key={pf.path}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <Text
                            style={{
                              flex: 1,
                              color: theme.colors.foregroundMuted,
                              fontSize: theme.fontSize?.sm ?? 12,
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
