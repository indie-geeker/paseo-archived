import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ArchiveVaultScreen } from "./client/screen";
import { VaultSettingsScreen } from "./client/settings";
import { VaultSidebarFooterItem, VaultSidebarHeaderItem } from "./client/sidebar-item";

export default function contribute(client: PluginClientContext) {
  const cleanups: (() => void)[] = [];

  cleanups.push(
    client.addScreen({
      id: "vault",
      title: "Archive Vault",
      Component: ArchiveVaultScreen,
    }),
  );

  cleanups.push(
    client.addSidebarFooterItem({
      id: "vault-footer",
      title: "Archive Vault",
      Component: VaultSidebarFooterItem,
    }),
  );

  cleanups.push(
    client.addSidebarHeaderItem({
      id: "vault-header",
      title: "Archive Vault",
      Component: VaultSidebarHeaderItem,
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "settings",
      title: "Archive Vault",
      icon: "Archive",
      Component: VaultSettingsScreen,
    }),
  );

  cleanups.push(
    client.addAction({
      id: "open-vault",
      title: "Open Archive Vault",
      icon: "Archive",
      context: "global",
      run({ openScreen }) {
        openScreen({ screenId: "vault" });
      },
    }),
  );

  cleanups.push(
    client.addKeybinding({
      action: "open-vault",
      combo: "Mod+Shift+A",
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-vault",
      action: "open-vault",
      keywords: [
        "archive",
        "archived",
        "vault",
        "clean",
        "cleanup",
        "delete",
        "empty",
        "inactive",
        "session",
        "disk",
        "vacuum",
        "归档",
        "会话",
        "删除",
        "清理",
        "空壳",
      ],
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "vault",
      description: "Open Archive Vault to manage empty workspaces, archived sessions, and disk",
      argumentHint: "[empty|agents|archived|disk]",
      context: "workspace",
      onSubmit({ args, openScreen }) {
        const arg = args.trim().toLowerCase();
        const tab =
          arg === "agents" || arg === "sessions"
            ? "agents"
            : arg === "archived" || arg === "workspaces"
              ? "archived_workspaces"
              : arg === "disk" || arg === "orphans"
                ? "disk"
                : "empty";
        openScreen({ screenId: "vault", params: { tab } });
      },
    }),
  );

  return () => {
    for (const stop of cleanups) {
      try {
        stop();
      } catch {
        // ignore teardown errors
      }
    }
  };
}
