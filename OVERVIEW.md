Archive Vault adds a workspace and session cleanup screen to Paseo that complements Paseo's built-in Archived views. It helps you locate empty or quiet workspaces, browse archived and closed agents across all projects, preview conversations before deletion, hard-delete selected sessions, and reclaim disk space in `paseo.db` and attachment directories.

## How it works

The server side inspects the daemon's local Paseo home directory (`~/.paseo` or `PASEO_HOME`), joins workspace metadata (`projects/workspaces.v2.json`), agent records (`agents/*/*.json`), live agent status from the Paseo API, and read-only SQLite timeline statistics from `paseo.db`.

Each workspace card displays both its workspace title and the nested agent titles inside it so mismatched workspace and agent names stay easy to identify. When you hard-delete an agent, the plugin delegates to the Paseo CLI (`paseo delete`) so the running daemon removes live state, the agent JSON file, and its database timeline cleanly without restarting. When deleting an agent leaves its parent workspace empty, the confirmation dialog offers to archive that workspace in the same step so it disappears from the active sidebar.

## Setup

- Requires Paseo `>=0.22.2`.
- Supported on macOS and Linux daemons.
- Uses Node's built-in `node:sqlite` when available, falling back to the `sqlite3` CLI if present.
- Requires no external accounts, API keys, or network access.
- See the repository README for installation and development commands.

## Capabilities, settings, and limits

- **Views:** Empty and quiet workspaces, cross-project sessions (archived, closed, and all) with multi-select batch deletion and read-only conversation preview, archived workspaces with residual agent cleanup, and disk usage breakdown with SQLite `VACUUM` and orphan attachment cleanup.
- **Entry points:** Sidebar item (configurable between footer and header) with optional cleanup count badge, Command Center action, `Mod+Shift+A` shortcut, and `/vault` slash command.
- **Settings:** Sidebar placement, cleanup badge toggle, quiet workspace day threshold, default opt-in for linked provider-native session cleanup, Trash vs. permanent removal mode, and orphan file grace window.
- **Data access:** Reads local files inside the daemon's Paseo home directory and, when inspecting or cleaning linked provider sessions, reads or removes session artifacts strictly inside `~/.gemini/antigravity-cli/brain`, `~/.claude/projects`, `~/.codex/sessions`, and `~/.pi/agent/sessions`. Sends no data over the network.
- **Safety and limitations:** Never deletes user project directories (`local_checkout`), blocks batch deletion of running agents, shows a dry-run preview before every destructive action, and defaults to moving optional provider files and orphan attachments to `~/.Trash` on macOS (or plugin-local trash on Linux). Because Paseo's daemon API provides workspace archiving rather than live workspace hard-deletion, routine cleanup hard-deletes agents and archives empty workspaces without restarting the daemon.
