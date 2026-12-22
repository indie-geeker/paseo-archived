import {
  type PluginSurfaceProps,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import {
  Loading,
  ScrollView,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { vaultSettings, vaultSettingsSchema, type VaultSettings } from "../shared/contracts";
import { messages } from "./i18n";

export function VaultSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const state = useSettings(vaultSettings);

  if (state.status === "loading") {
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

  if (state.status === "error" || state.status === "invalid") {
    return (
      <View style={{ flex: 1, padding: 20, backgroundColor: theme.colors.surface0 }}>
        <Text style={{ color: theme.colors.statusDanger }}>{state.error}</Text>
      </View>
    );
  }

  const values = vaultSettingsSchema.parse(state.values);

  const update = async (patch: Partial<VaultSettings>) => {
    const ok = await state.save({ ...values, ...patch }, state.revision);
    if (ok) {
      toast.show(t("settingsSaveSuccess"), { variant: "success" });
    } else if (state.saveError) {
      toast.error(state.saveError);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{
        padding: layout.compact ? 16 : 24,
        gap: 18,
      }}
    >
      <SettingsSection title={t("settingsGeneralTitle")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settingsSidebarSlot")}
            hint={t("settingsSidebarSlotHint")}
            value={values.sidebarSlot}
            disabled={state.saving}
            options={[
              { label: t("settingsSlotFooter"), value: "footer" },
              { label: t("settingsSlotHeader"), value: "header" },
            ]}
            onValueChange={(sidebarSlot) => {
              void update({ sidebarSlot });
            }}
          />
          <SettingsSwitch
            label={t("settingsShowBadge")}
            hint={t("settingsShowBadgeHint")}
            value={values.showSidebarBadge}
            disabled={state.saving}
            onValueChange={(showSidebarBadge) => {
              void update({ showSidebarBadge });
            }}
          />
          <SettingsSelect
            label={t("settingsInactiveDays")}
            hint={t("settingsInactiveDaysHint")}
            value={String(values.inactiveDaysThreshold)}
            disabled={state.saving}
            options={[
              { label: "3d", value: "3" },
              { label: "7d", value: "7" },
              { label: "14d", value: "14" },
              { label: "30d", value: "30" },
              { label: "60d", value: "60" },
            ]}
            onValueChange={(val) => {
              void update({ inactiveDaysThreshold: Number(val) });
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settingsCleanupTitle")}>
        <SettingsCard>
          <SettingsSwitch
            label={t("settingsDefaultProvider")}
            hint={t("settingsDefaultProviderHint")}
            value={values.defaultDeleteProviderFiles}
            disabled={state.saving}
            onValueChange={(defaultDeleteProviderFiles) => {
              void update({ defaultDeleteProviderFiles });
            }}
          />
          <SettingsSelect
            label={t("settingsDeleteMode")}
            hint={t("settingsDeleteModeHint")}
            value={values.deleteMode}
            disabled={state.saving}
            options={[
              { label: t("modeTrash"), value: "trash" },
              { label: t("modePermanent"), value: "permanent" },
            ]}
            onValueChange={(deleteMode) => {
              void update({ deleteMode });
            }}
          />
          <SettingsSelect
            label={t("settingsOrphanGrace")}
            hint={t("settingsOrphanGraceHint")}
            value={String(values.orphanGraceHours)}
            disabled={state.saving}
            options={[
              { label: "12h", value: "12" },
              { label: "24h", value: "24" },
              { label: "72h", value: "72" },
              { label: "168h (7d)", value: "168" },
            ]}
            onValueChange={(val) => {
              void update({ orphanGraceHours: Number(val) });
            }}
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
