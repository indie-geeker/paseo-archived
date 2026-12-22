# Archive Vault (`paseo-archived`)

A visual session, empty-workspace, and disk-cleanup manager plugin for [Paseo](https://paseo.sh), designed to complement Paseo's built-in **Archived** views.

> 中文简介：**会话归档管家（Archive Vault）** 是与 Paseo 原生归档形成互补的可视化会话管理插件，用于发现并清理空壳/静默工作区、跨项目预览并批量彻底删除已归档会话、分析并回收 `paseo.db` 及孤儿附件空间，并支持安全联动移入废纸篓清理底层 Provider 本地会话。

## Why Archive Vault?

Paseo's built-in archive features focus on soft-archiving workspaces and viewing archived agents inside a single workspace. Over time, several operational gaps appear:

- **Empty / Inactive workspaces accumulate** when all agents inside a workspace are archived or deleted, yet the workspace itself remains unarchived in the sidebar.
- **Workspace titles vs. Agent titles diverge**, making it hard to match sidebar entries with `paseo ls -a`.
- **No UI for hard-deleting archived sessions** — soft-archived agents remain in `~/.paseo/agents/` and `paseo.db`, and linked provider-native session files stay on disk.
- **No visibility into Paseo disk usage** across `paseo.db`, attachments, uploads, and orphaned temporary files.

Archive Vault bridges these gaps with a cross-platform React Native UI and a safe, daemon-side cleanup engine.

## Screenshots

### Empty & Quiet Workspaces
![Empty and quiet workspaces](assets/screenshot-empty-en.png)

### Cross-Project Sessions & Dry-Run Confirmation
![Archived sessions browser](assets/screenshot-sessions-en.png)
![Dry-run cleanup confirmation](assets/screenshot-confirm-en.png)

### Paseo Disk Breakdown, SQLite VACUUM & Orphan Files
![Paseo disk breakdown and orphan cleanup](assets/screenshot-disk-en.png)

## Features

- **Empty & Inactive Workspaces**
  - Detects active workspaces with `0` active agents (empty shells) as well as quiet workspaces exceeding a configurable inactivity threshold.
  - Displays each workspace alongside its nested agents (showing both the workspace title and the original agent prompt title, provider, timeline rows, and disk usage).
  - One-click **Clean & Archive** (hard-deletes archived agents inside and archives the workspace so it immediately leaves the sidebar) or **Archive & Hide from Sidebar** for already-empty workspaces.
- **Cross-Project Sessions Browser**
  - Filter across all projects by status (**Archived**, **Closed**, **All**), project, provider, and keyword (matches workspace title, agent title, ID, model, and path).
  - Sort by recent activity, estimated disk size, or timeline row count.
  - Read-only **Session Preview** (uses Paseo's native `<AgentChat composer={false} />` plus file & metadata inspector).
  - Multi-select **Batch Hard Delete** with automatic detection of parent workspaces that become empty — pre-checking **Archive empty parent workspaces** so no empty shells remain in the sidebar.
- **Archived Workspaces**
  - Inspect archived workspaces in `workspaces.v2.json` and purge any residual archived agents inside them without restarting the daemon.
- **Disk Usage & Orphan Cleanup**
  - Visual breakdown of `paseo.db`, `paseo.db-wal`, `agents/`, `paseo-attachments/`, `desktop-attachments/`, `uploads/`, `creations/`, `agent-requests/`, and daemon logs.
  - One-click SQLite **`VACUUM`** to reclaim freed `paseo.db` space and clean orphaned `timeline_scopes`.
  - Orphaned attachment and artifact scanner (protects recent files within a configurable grace window and skips anything referenced by existing timelines or agents).
- **Optional Provider-Native Session Cleanup**
  - Maps persisted session IDs to local provider session artifacts under:
    - `~/.gemini/antigravity-cli/brain/<sessionId>` (Antigravity)
    - `~/.claude/projects/...` (Claude)
    - `~/.codex/sessions/...` (Codex)
    - `~/.pi/agent/sessions/...` (Pi)
  - Opt-in checkbox inside the dry-run confirmation modal, defaulting to **Move to Trash** (`~/.Trash` on macOS).

## Installation

### From GitHub (Direct)

```bash
paseo plugin add git:indie-geeker/paseo-archived
```

### From the Paseo Plugin Registry (once approved)

```bash
paseo plugin add indie-geeker/paseo-archived
```

### Local Development

```bash
git clone https://github.com/indie-geeker/paseo-archived.git
cd paseo-archived
npm install
npm run typecheck
npm test
paseo plugin install /absolute/path/to/paseo-archived
paseo plugin ls paseo-archived
```

After editing source files, reload the plugin without restarting the daemon:

```bash
npm run typecheck && paseo plugin reload paseo-archived
```

## Entry Points & Settings

- **Sidebar:** Appears in the sidebar footer by default (switchable to sidebar header in Settings) with an optional count badge.
- **Keyboard Shortcut:** `Cmd+Shift+A` (macOS) / `Ctrl+Shift+A` (rebindable in **Settings → Shortcuts**).
- **Command Center:** Search `Archive Vault` / `归档`.
- **Slash Command:** `/vault [empty|agents|archived|disk]`.
- **Plugin Settings (**Settings → Plugins → Archive Vault**):**
  - Sidebar placement (`Footer` / `Header`) & badge toggle
  - Quiet workspace threshold (`3d` – `60d`, default `7d`)
  - Default opt-in for linked Provider local session cleanup (default `off`)
  - File removal mode (`Move to Trash` / `Permanent Delete`, default `Trash`)
  - Orphan file safety grace window (`12h` – `168h`, default `24h`)

## Safety & Data Access

- **Zero network transmission:** All scanning and cleanup run locally on the daemon host.
- **Strict path allowlist:** File removal is strictly restricted to Paseo artifact directories and known provider session directories. User project checkouts (`local_checkout`) are never modified or deleted.
- **Live-daemon safe:** Agent deletion delegates to `paseo delete`, and workspace archiving uses the Paseo SDK (`paseo.workspaces.archive`), keeping daemon memory consistent without restarts.
- **Dry-run preview & protection:** Running agents are automatically skipped from batch deletion, and every destructive action displays an exact file and size preview before execution.

## Requirements

- Paseo `>=0.22.2`
- macOS or Linux daemon host

## License

[MIT](./LICENSE) © 2026 indie-geeker
