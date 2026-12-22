会话归档管家（Archive Vault）为 Paseo 提供可视化的工作区与会话清理界面，与 Paseo 自带的归档视图形成互补。它用于识别空壳或长期静默的工作区、跨项目筛选已归档与已关闭会话、删除前只读预览对话内容、批量彻底删除会话，以及清理 `paseo.db` 和孤儿附件占用的磁盘空间。

## 工作方式

插件服务端读取 Daemon 本地的 Paseo 数据目录（`~/.paseo` 或 `PASEO_HOME`），将工作区元数据（`projects/workspaces.v2.json`）、Agent 记录（`agents/*/*.json`）、Daemon 实时状态以及 `paseo.db` 的只读时间线统计关联在一起。

每张工作区卡片同时展示工作区标题与内部嵌套的 Agent 原标题，避免因工作区名称与会话首条提示词不一致而难以定位。彻底删除 Agent 时，插件调用 Paseo CLI（`paseo delete`），由运行中的 Daemon 同步移除内存状态、Agent JSON 与数据库时间线记录，无需重启 Daemon。若删除后父工作区变为无活跃会话的空壳，确认弹窗会默认提供同时归档该工作区的选项，使其立即移出侧边栏。

## 环境与配置

- 需要 Paseo `>=0.22.2`。
- 支持 macOS 与 Linux Daemon。
- 优先使用 Node 内置 `node:sqlite`，不可用时自动降级调用系统 `sqlite3` CLI。
- 无需外部账号、API 密钥或网络连接。
- 安装与开发命令请参考仓库 README。

## 功能、设置与边界

- **四个视图：** 空壳与静默工作区、跨项目会话总览（支持只读预览与批量彻底删除）、已归档工作区（支持清理残留会话）、磁盘分布与维护（支持 `paseo.db` 的 `VACUUM` 收缩与孤儿附件清理）。
- **入口方式：** 侧边栏入口（支持在底部/顶部之间切换并显示待清理角标）、Command Center 动作、`Mod+Shift+A` 快捷键以及 `/vault` 斜杠命令。
- **插件设置：** 侧边栏位置、角标开关、静默工作区天数阈值、是否默认勾选同步清理 Provider 本地会话、移入废纸篓或永久删除模式、孤儿文件安全保护期。
- **数据访问：** 仅读取 Daemon 本地 Paseo 目录；在检查或用户显式勾选联动清理时，仅访问 `~/.gemini/antigravity-cli/brain`、`~/.claude/projects`、`~/.codex/sessions` 与 `~/.pi/agent/sessions` 内的会话文件。不向网络发送任何数据。
- **安全与限制：** 绝不删除用户本地项目代码目录（`local_checkout`），禁止批量删除运行中的会话，每次删除前均展示 Dry-Run 预览清单，可选的 Provider 会话与孤儿文件默认移入系统废纸篓（macOS 为 `~/.Trash`，Linux 为插件本地回收目录）。由于 Paseo Daemon 原生仅提供工作区归档而无热删工作区接口，常规清理采用「彻底删除 Agent + 归档空壳工作区」的热生效策略，无需重启 Daemon。
