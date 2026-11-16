# Agent Status Dock

桌面上的蜡笔小怪兽，一只对应一个正在跑的 Claude Code 或 Codex 会话，另有一个控制台浮窗列出所有会话。

- 桌宠显示会话正在做什么，比如读文件、改代码、跑命令。
- 需要批准操作时，桌宠跑到鼠标旁边，可以在它身上拒绝或按住允许。
- 会话问你问题或等你确认计划时，桌宠也会过来，点"去 … 回答"跳到那个对话。
- 控制台显示每个会话的状态、上下文占用和花费。

目前只支持 macOS。

## 安装

```bash
pnpm install
pnpm dist
```

打好的 app 在 `dist/mac-arm64/Agent Status Dock.app`，拖进"应用程序"文件夹再打开。第一次启动会把自己加进登录项，开机自动运行；不需要的话在菜单里关掉"开机自动启动"。

不打包也能直接跑：`pnpm start`。

启动后菜单栏会出现一个小怪兽图标，左键开关控制台，右键是菜单。

## 接入 Claude Code

```bash
pnpm hooks:install
```

装到 `~/.claude/settings.json`，所有会话都会出现桌宠。只在一个项目里试：

```bash
node scripts/hooks.mjs install --project /path/to/project
```

卸载：

```bash
pnpm hooks:uninstall
```

安装和卸载只改本项目加的条目，改之前会备份原文件。桌宠没开时 hook 自动跳过，不影响 Claude Code。

## 接入 Codex

```bash
pnpm hooks:install:codex
```

装完在 Codex 里输入 `/hooks`，信任 Agent Board 这几条后才生效。卸载用 `pnpm hooks:uninstall:codex`。

Codex 会话暂时没有花费和上下文数据。

## 使用

**批准**：点"拒绝"或按住"允许"。45 秒内没处理，交回会话自己的弹窗。

**问题和计划确认**：桌宠只显示内容，回答在会话里完成。Claude 桌面端、Codex 桌面端、VS Code / Cursor 的 Claude Code 插件里的会话可以直接跳到对话，其他情况只切到对应的 app。

**拖动**：按住拖走，或者甩到另一块屏幕，松手的地方就是它的新位置。菜单里有"桌宠回到默认位置"。

**勿扰模式**（菜单里）：桌宠不再跑过来，批准直接走会话自己的弹窗。

### 物种

每种项目类型对应一种怪，颜色区分不同项目。

| 项目类型 | 物种 |
|---|---|
| 前端 | 长臂高个 |
| 后端 | 方块大嘴 |
| 数据 / ML | 刺球 |
| 基础设施 | 长毛怪 |
| 客户端（手机、桌面） | 眼柄怪 |
| 文档 / 写作 | 独眼 |
| 其他 | 斑点豆 |

类型按项目的依赖和文件自动判断。认错了可以在项目根目录放一个 `.agent-board.json`，写 `{"type": "fe"}`，可选值 `fe` `be` `da` `ops` `mo` `doc` `misc`，顺序同上表。

### 控制台

| 符号 | 状态 |
|---|---|
| ! | 等你批准 |
| ? | 等你回复 |
| 转圈 | 干活中 |
| … | 思考中 |
| ≋ | 压缩上下文 |
| ✓ | 完成 |
| z | 睡着 |
| × | 出错 |

顶部按状态汇总，点 ! 或 ? 直接去处理。每个会话一行，带上下文占用圆环和花费，鼠标停上去看具体数字。

用量区的圆环是 5 小时额度：在 Claude Code 里看过 `/usage` 后显示已用百分比，否则显示离重置还有多久。花费按 API 价格折算，用订阅套餐的话只是用量参考。

## 配置

`~/.agent-board/config.json`，第一次启动时生成。

| 键 | 默认值 | 说明 |
|---|---|---|
| `port` | 47321 | 本地 hook 服务端口 |
| `token` | 随机生成 | hook 地址里的口令 |
| `approvalWaitSec` | 45 | 桌宠上等批准的秒数 |
| `projectTypes` | `{}` | 按路径指定项目类型，如 `{"/path/to/project": "be"}` |

改了 `port` 或 `token` 后要重新安装 hooks。

## 不接真实会话先看效果

```bash
pnpm sim
```

模拟几个项目跑一遍各种状态，大约一分钟。`pnpm sim perm` 只发一个批准请求，`pnpm sim end` 结束全部模拟会话。

## 开发

`pnpm dev` 启动时会打印收到的每个 hook 事件。`pnpm icon` 重新生成应用图标（`build/icon.icns`）。

不开 Electron 也能看页面，会自动用模拟数据：

```bash
python3 -m http.server 5180 --directory src/renderer
```

打开 `index.html` 看桌宠，`console.html` 看控制台，`gallery.html` 看所有物种的全部动作。

## 已知问题

- 点桌宠时，焦点可能从编辑器切走。
- 鼠标停在桌宠身上时点击会被它接住，想点后面的东西先把它拖开。
