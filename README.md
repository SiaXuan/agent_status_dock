# Agent Status Dock

桌面上的蜡笔小怪兽，一只对应一个正在跑的 Claude Code 或 Codex 会话，另有一个控制台浮窗列出所有会话。

- 桌宠显示会话正在做什么，比如读文件、改代码、跑命令。
- 需要批准操作时，桌宠跑到鼠标旁边，可以在它身上拒绝或按住允许。
- 会话问你问题或等你确认计划时，桌宠也会过来，点"去 … 回答"跳到那个对话。
- 控制台显示每个会话的状态、上下文占用和花费。

支持 macOS（Apple 芯片）和 Windows 10 / 11（x64）。

## 安装

**macOS**：打开 `Agent Status Dock-<版本>-arm64.dmg`，把 app 拖进"应用程序"文件夹。app 没有经过 Apple 公证，第一次打开会被系统拦下：到"系统设置 → 隐私与安全性"，在页面下方点"仍要打开"。

**Windows**：运行 `Agent Status Dock-Setup-<版本>.exe`，装完自动打开。安装包没有签名，SmartScreen 会提示"Windows 已保护你的电脑"，点"更多信息"再点"仍要运行"。

第一次启动会把自己加进开机启动，不需要的话在菜单里关掉"登录时打开"（Windows 上是"开机时启动"）。小怪兽图标在 macOS 的菜单栏、Windows 任务栏右下角的托盘里，左键开关控制台，右键是菜单。控制台右上角的 ⋯ 也能打开这个菜单，控制台收起时右键它。菜单栏图标多的 Mac 上，图标可能被刘海挡住，这时从控制台打开。

## 连接 Claude Code 和 Codex

在菜单里勾上"连接 Claude Code"或"连接 Codex"，取消勾选就是断开。

- Claude Code 的设置写在 `~/.claude/settings.json`，Codex 的写在 `~/.codex/hooks.json`（Windows 上 `~` 是用户目录）。只改 Agent Board 自己加的条目，改之前会在旁边备份原文件。
- Codex 连接后要在 Codex 里输入 `/hooks`，信任 Agent Board 这几条才会生效。
- 桌宠没开时 hook 自动跳过，不影响 agent 正常使用。
- Codex 会话暂时没有花费和上下文数据。

从源码运行时也可以用命令装，`--project` 只装到一个项目里：

```bash
pnpm hooks:install            # 或 hooks:install:codex
pnpm hooks:uninstall          # 或 hooks:uninstall:codex
node scripts/hooks.mjs install --project /path/to/project
```

## 使用

**批准**：点"拒绝"或按住"允许"。45 秒内没处理，交回会话自己的弹窗。

**问题和计划确认**：桌宠只显示内容，回答在会话里完成。Claude 桌面端、Codex 桌面端、VS Code / Cursor 的 Claude Code 插件里的会话可以直接跳到对话，其他情况只切到对应的 app。

**拖动**：按住拖走，或者甩到另一块屏幕，松手的地方就是它的新位置。菜单里有"重置桌宠位置"。

**勿扰模式**（菜单里）：桌宠不再跑过来，批准直接走会话自己的弹窗。

**下线**：不打算再回去的会话（比如 Claude 桌面端里聊完的对话，它不会自己结束），点桌宠打开卡片点"下线"，或者在控制台那一行点 ×。之后回到那个对话继续用，它会再出来。

**靠右排列**（菜单里）：所有桌宠在屏幕最右边排成一列，按会话开始的先后从上往下站，避开控制台，一列站满了往左再排一列。需要你处理时照样跑过来，处理完回到自己的位置。把一只拖到队伍里别的位置，它就换到那个位置。多块屏幕时各自排在所在屏幕的右边。

**后台运行中**：这一轮结束了，但会话启动的后台命令或后台 agent 还在跑时，桌宠不睡，头顶一个沙漏，卡片里列出后台在跑什么、跑了多久。等它们都结束才去睡。开着的开发服务器这类一直跑的命令也算在内。设了定时唤醒（/loop、定时任务）的会话睡觉时，旁边放着一个闹钟。

### 物种

每种项目类型对应一种怪，颜色区分不同项目。每只身上都写着类别，戴法各不相同。

| 项目类型 | 物种 | 身上写的 |
|---|---|---|
| 前端 | 长臂高个 | 举牌子 Frontend |
| 后端 | 方块大嘴 | 围兜 Backend |
| 数据 / ML | 刺球 | 头巾 Data |
| 基础设施 | 长毛怪 | 绶带 Infra |
| 客户端（手机、桌面） | 眼柄怪 | 工卡 Client |
| 文档 / 写作 | 独眼 | 便利贴 Docs |
| 其他 | 斑点豆 | 铭牌 Other |

类型按项目的依赖和文件自动判断。根目录第一层看不出来时（比如每个作业一个文件夹的课程仓库），按子文件夹里最多的那种算。认错了可以在项目根目录放一个 `.agent-board.json`，写 `{"type": "fe"}`，可选值 `fe` `be` `da` `ops` `mo` `doc` `misc`，顺序同上表。

### 控制台

| 符号 | 状态 |
|---|---|
| ! | 等你批准 |
| ? | 等你回复 |
| 转圈 | 干活中 |
| … | 思考中 |
| 沙漏 | 后台运行中 |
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

```bash
pnpm install
pnpm start      # 从源码运行
pnpm dev        # 同上，并打印收到的每个 hook 事件
pnpm test       # 单元测试
pnpm dist       # 打 macOS 包：dist/Agent Status Dock-<版本>-arm64.dmg
pnpm dist:win   # 打 Windows 安装包：dist/Agent Status Dock-Setup-<版本>.exe（在 Windows 上跑）
pnpm icon       # 重新生成应用图标 build/icon.icns 和 build/icon.ico
```

`node scripts/smoke.mjs` 启动打包好的 app，发一轮模拟事件，截图和日志存到 `smoke/`。推到 main 时（只改文档除外），GitHub Actions 会在 Windows 上打包、安装并跑这个测试，安装包、截图和日志在这次运行的 windows 附件里。也可以在 Actions 页面手动运行。

不开 Electron 也能看页面，会自动用模拟数据：

```bash
python3 -m http.server 5180 --directory src/renderer
```

打开 `index.html` 看桌宠，`console.html` 看控制台，`gallery.html` 看所有物种的全部动作。

## 已知问题

- 点桌宠时，焦点可能从编辑器切走。
- 鼠标停在桌宠身上时点击会被它接住，想点后面的东西先把它拖开。
