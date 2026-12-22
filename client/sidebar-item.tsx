import {
  type PluginSidebarItemProps,
  useRpc,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { getSidebarSummaryRpc, vaultSettings, vaultSettingsSchema } from "../shared/contracts";
import { messages } from "./i18n";

function VaultSidebarRow({
  slot,
  theme,
  currentScreen,
  openScreen,
}: PluginSidebarItemProps & { slot: "footer" | "header" }) {
  const { t } = useTranslation(messages);
  const settingsState = useSettings(vaultSettings);
  const fetchSummary = useRpc(getSidebarSummaryRpc);

  const settings =
    settingsState.status === "ready"
      ? vaultSettingsSchema.parse(settingsState.values)
      : vaultSettingsSchema.parse({});

  const activeInThisSlot = settings.sidebarSlot === slot;

  const summaryQuery = useQuery({
    queryKey: ["vault-sidebar-summary"],
    enabled: activeInThisSlot && settings.showSidebarBadge,
    refetchInterval: 30_000,
    queryFn: () => fetchSummary({}),
  });

  if (!activeInThisSlot) return null;

  const emptyCount = summaryQuery.data?.emptyWorkspaceCount ?? 0;
  const archivedCount = summaryQuery.data?.archivedAgentCount ?? 0;
  const attentionCount = emptyCount + archivedCount;

  const trailing =
    settings.showSidebarBadge && attentionCount > 0 ? (
      <View
        style={{
          paddingHorizontal: 6,
          paddingVertical: 1,
          borderRadius: 999,
          backgroundColor:
            emptyCount > 0 ? theme.colors.statusWarning : theme.colors.surface2,
        }}
      >
        <Text
          style={{
            color:
              emptyCount > 0 ? theme.colors.accentForeground : theme.colors.foregroundMuted,
            fontSize: Math.max(10, (theme.fontSize?.sm ?? 12) - 1),
            fontWeight: "700",
          }}
        >
          {attentionCount}
        </Text>
      </View>
    ) : undefined;

  return (
    <SidebarRow
      icon="Archive"
      label={t("sidebarTitle")}
      active={currentScreen?.screenId === "vault"}
      trailing={trailing}
      onPress={() => openScreen({ screenId: "vault" })}
    />
  );
}

export function VaultSidebarFooterItem(props: PluginSidebarItemProps) {
  return <VaultSidebarRow {...props} slot="footer" />;
}

export function VaultSidebarHeaderItem(props: PluginSidebarItemProps) {
  return <VaultSidebarRow {...props} slot="header" />;
}
