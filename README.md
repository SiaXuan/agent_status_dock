# Agent Status Dock

桌面上的蜡笔小怪兽，一只对应一个正在跑的 Claude Code 会话。它们默认在主屏右半边溜达（底部留空，不挡输入框，也会绕开控制台），干活时满头大汗，完成后回窝睡觉。需要你批准操作时，会跑到鼠标所在的那块屏幕、鼠标旁边，你可以直接在它身上点"拒绝"或"按住允许"。

嫌它挡事可以直接拖走：按住拖到任何地方（包括外接屏），或者甩出去，它会飞一段、撞到屏幕边弹回来，飞过两块屏幕的交界就到另一块屏上。落地的位置就是它的新家，之后在那附近溜达，下次打开也还在那里。菜单栏里有"桌宠回到默认位置"。

干活时桌宠会摆出小道具玩一个小场景：在水洼边钓鱼、给花盆浇水直到开花、在小画架上画画、织条纹围巾、挖土找宝贝、搭积木（搭到四块就塌）、推雪球。每个物种有自己最常玩的一个，一轮演完换下一个，中间偶尔插一段转圈、擦汗、憋气冒烟。当前在用的工具会影响挑哪个：读文件和搜索时多钓鱼，改代码时多画画、搭积木、织围巾，跑命令时多挖宝、推雪球。桌宠会侧过身朝着手里的道具，走路时朝着前进方向，转圈时脸会真的转到背后再转回来。思考、等你回复时也会换着动作。睡觉时各自垫着坐垫、盖着小毯子，偶尔吹个鼻涕泡。所有动作可以在动画图鉴里一次看全（见下文"调试"）。

控制台浮窗以图形为主。颜色只用来区分是哪只桌宠，状态用符号表示：转圈是干活中，… 思考中，? 等你回复，! 等你批准，✓ 完成，z 睡着，× 出错，≋ 压缩上下文；只有 ! 和 ? 带颜色。顶部按状态汇总有几个会话，点 ! 或 ? 直接去处理。

用量区：圆环在拿得到套餐用量时显示 5 小时额度已用的百分比，拿不到时是离重置的倒计时；旁边是这 5 小时和今天按 API 价折算的花费、今天每小时的花费柱子，以及今天花费的构成（输出、缓存读取、缓存写入、输入）。

每个会话一行，带上下文占用的小圆环（过半变黄、过 80% 变红）和花费。鼠标停在上面能看到具体数字。点"–"会收成一条半透明的小条，留在原地，可以拖动，点一下展开。

目前是 macOS 上的 Electron 原型，只接了 Claude Code（终端、VS Code 扩展、Claude 桌面端的 Code 标签页都走同一套 hooks）。

## 运行

```bash
pnpm install
pnpm start
```

第一次 `pnpm start` 会下载 Electron 二进制。启动后菜单栏会出现一个小怪兽图标：左键展开或收起控制台，右键是菜单（控制台展开、小条、隐藏，勿扰模式，隐藏桌宠，桌宠回到默认位置，退出）。控制台的位置、模式和每个项目桌宠的落脚点记在 `~/.agent-board/ui-state.json`。

## 控制台里的数字从哪来

token 和花费读的是 Claude Code 写在本机的会话记录（`~/.claude/projects/**/*.jsonl`），所以终端、VS Code、桌面端的会话都算在内，包括桌宠启动之前就开着的会话。

- 花费按 API 价格折算，缓存写入、缓存读取、fast 模式各按各的价格算。用订阅套餐的话不会真的按这个扣费，可以当作用量参考。
- 套餐用量百分比（客户端里显示的那个数）没有公开的实时来源。Claude Code 加载用量时（比如在终端里输入 `/usage`）会在 `~/.claude.json` 里存一份，控制台会读这份数据：只要它还属于当前这个 5 小时窗口，圆环就显示百分比，并在悬停说明里写明是多久之前的数。窗口重置后这份数据就不用了。
- 没有这份数据时，重置时间是估算的：从最近一次连续 5 小时没有使用的空档开始推算，每个窗口从第一条消息所在的整点开始，持续 5 小时。估算只看得到 Claude Code 的用量，如果你也在网页或 App 里聊天，实际窗口可能开始得更早。
- 花费只是谁用得多的参考，和客户端的百分比对不上：百分比还包括网页和 App 里的聊天，各模型怎么折算也不公开。

## 接入 Claude Code

桌宠靠 Claude Code 的 http hooks 拿状态。先看一眼要加的配置：

```bash
pnpm hooks:print
```

装到全局（所有项目的会话都会出现桌宠）：

```bash
pnpm hooks:install
```

只想先在某个项目里试：

```bash
node scripts/hooks.mjs install --project /path/to/your/project
```

卸载时只删除这个脚本加的条目，你原有的 hooks 不受影响；每次改动前都会在旁边备份一份 settings 文件：

```bash
pnpm hooks:uninstall
```

桌宠没开的时候，hook 连不上会直接跳过，不影响 Claude Code 正常使用。

## 不接真实会话，先看效果

```bash
pnpm sim
```

会模拟七个不同类型的项目，跑一遍思考、干活、subagent、压缩上下文、出错、等你回复、等你批准、完成这些状态，大约一分钟。`pnpm sim perm` 只发一个批准请求，`pnpm sim end` 让模拟的会话全部下线。

## 状态对照

| Claude Code 事件 | 桌宠 |
|---|---|
| SessionStart | 撕开屏幕钻出来 |
| UserPromptSubmit | 歪头思考，头上冒泡泡 |
| PreToolUse / PostToolUse | 干活：冒汗、冒热气，各物种有自己的招牌动作 |
| PermissionRequest | 跑到鼠标旁边要批准；4 秒没理会气鼓鼓地胀起来 |
| Notification (idle_prompt 等) | 举着问号等你回复 |
| PreCompact | 抱着纸团吃，吃完打嗝 |
| SubagentStart / SubagentStop | 身边分出一只没手没脚的跳跳怪，结束后合回去 |
| Stop | 庆祝、打哈欠，然后走回窝里睡觉 |
| StopFailure | 晕倒，头上绕星星 |
| SessionEnd | 钻回屏幕里 |

## 物种怎么定

物种看项目类型，颜色看项目路径，同一个项目每次出现都是同一只。

| 项目类型 | 物种 | 怎么识别 |
|---|---|---|
| 前端 | 长臂高个 | package.json 里有 react、vue、vite 等 |
| 后端 | 方块大嘴 | go.mod、Cargo.toml，或依赖里有 express、fastapi、django 等 |
| 数据 / ML | 刺球 | 有 .ipynb，或依赖里有 torch、pandas 等 |
| 基础设施 | 长毛怪 | Dockerfile、.tf、k8s、helm 等 |
| 移动端 | 眼柄怪 | xcodeproj、Package.swift、pubspec.yaml、react-native 等 |
| 文档 / 写作 | 独眼 | 大部分是 .md / .tex |
| 其他 | 斑点豆 | 以上都不是 |

认错了可以在项目根目录放一个 `.agent-board.json`，写 `{"type": "fe"}`，或者在 `~/.agent-board/config.json` 的 `projectTypes` 里按路径指定。

## 批准是怎么工作的

PermissionRequest hook 会被本地服务挂起，最多等 `approvalWaitSec` 秒（默认 45，在 `~/.agent-board/config.json` 里改）。这段时间里在桌宠上点"拒绝"或按住"允许"，结果直接回给 Claude Code；没人处理就回一个空响应，交给原来的弹窗。勿扰模式下不挂起，原生弹窗立刻出现，桌宠只在原地冒感叹号。

允许必须按住 0.7 秒，防止桌宠凑过来时误点。

## 已知问题

- hook 挂起期间原生弹窗会不会同时出现，Claude Code 文档没写，需要实际用起来确认。
- macOS 上"非激活面板"样式没有生效（启动日志里有一条警告），点桌宠时焦点可能会从编辑器切走。
- 鼠标停在桌宠身上时它会接住点击（为了能拖它），想点它身后的东西就先把它扔开。
- Codex 还没接。

## 目录

```
src/main/       Electron 主进程：覆盖层和控制台窗口、菜单栏、hook 服务、会话状态机、项目类型识别、用量统计（usage.js）
src/renderer/   页面：小怪兽绘制（pets.js）、桌宠漫游和批准卡片（app.js）、控制台（console.*）
src/shared/     配置（端口、token）
scripts/        hooks 安装脚本、事件模拟脚本
design/         形象和动作的设计稿（单个 HTML，浏览器直接打开）
```

调试：`pnpm dev` 会打印收到的每个 hook 事件；设置 `AGENT_BOARD_SNAPSHOT=/tmp/overlay.png` 会每 2 秒把覆盖层截成图片，控制台开着时另存一张 `/tmp/overlay-console.png`。不开 Electron 也能看页面：在 `src/renderer` 下起一个静态服务器打开 `index.html` 或 `console.html`，会自动用模拟数据；打开 `gallery.html` 是动画图鉴，每个物种的每个动作排成一张表。

```bash
python3 -m http.server 5180 --directory src/renderer
```
