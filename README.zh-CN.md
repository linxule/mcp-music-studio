# MCP Music Studio

[English](https://github.com/linxule/mcp-music-studio/blob/main/README.md) · **简体中文** · [Français](https://github.com/linxule/mcp-music-studio/blob/main/README.fr.md) · [日本語](https://github.com/linxule/mcp-music-studio/blob/main/README.ja.md)

[![npm](https://img.shields.io/npm/v/mcp-music-studio)](https://www.npmjs.com/package/mcp-music-studio) [![CI](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml) [![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](https://github.com/linxule/mcp-music-studio/blob/main/LICENSE)

在聊天里点一段音乐，就来一支乐队为你演奏。你看得见谁在演奏，可以边放边改，还有一个座位留给你。

<a href="https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/everybody-loud.jpg" alt="从高处俯看红色地板上的约三十件乐器：弦乐和管乐围成一大圈，圈里是三角钢琴、架子鼓、低音提琴、吉他和颤音琴。画面上横着白色大字 Everybody. Loud." width="800"></a>

[观看短片（有声音）](https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4)。乐器和它们的声音就是播放器里的。为了拍片，座位由我们安排，镜头也由我们移动。

Music Studio 是一个 MCP 服务器。MCP 是给 AI 助手添加额外工具的标准方式，所以凡是支持它的智能体和聊天应用都能演奏：Claude、Codex、Antigravity、Cursor 等等。在 Claude、claude.ai 和其他支持 MCP Apps 的应用里，播放器会直接出现在对话中；在终端里，比如 Codex CLI 或 Claude Code，你会得到一个链接，在浏览器里打开播放器；作品较长时，AI 会先问你，因为这样的链接要把作品存到网上。

## 快速开始

把这段话发给你的智能体。Codex、Antigravity、Claude Code 等会先问你想用哪一种，然后自己完成设置。

```text
请为你自己接入 Music Studio 这个 MCP 服务器，在我的所有项目里都能用。先问我要哪一种：
- 托管版，无需安装： https://music-studio.linxule.com/mcp
- 在我自己的电脑上运行，需要 Node 20.11 或更新版本，只有这一种会在我听到之前先运行一遍现场编程的代码，检查有没有问题： npx -y mcp-music-studio --stdio （在终端里请加上 --render-mode browser）
然后给我来一首舒缓的弦乐圆舞曲。如果得先重启你，就告诉我重启后该对你说什么。
```

在聊天应用里，需要你自己添加。在 Claude 和 claude.ai 里，打开设置，进入 Connectors，添加一个自定义连接器，粘贴 `https://music-studio.linxule.com/mcp`。

然后用你自己的话点音乐就行，比如：

- “来段慢弦乐，天都黑了。”
- “放点洗碗听的。”
- “来首布鲁斯，给我留个座。”

无需注册账号。浏览器可能会先拦住声音，在播放器里点一次 Play 即可。

## 你可以做什么

- **乐谱。** 用 ABC 记谱法写谱，绘制成五线谱，用真实乐器的录音来演奏：弦乐、木管、铜管、钢琴、吉他、竖琴和打击乐器，强弱照谱面来。128 种乐器里的其余部分用 General MIDI 音色。加上摇滚、爵士、巴萨诺瓦等风格，就有乐队加入。[乐谱详细介绍](https://github.com/linxule/mcp-music-studio/blob/main/docs/sheet-music.md)（英文）
- **乐队。** 舞台（Stage）上，每个声部都有自己的乐器，从小提琴到西塔琴、管风琴、八音盒，正在发声的地方会亮起来，细到哪个琴键、哪根弦。点一下乐谱旁边的名字，这位乐手就休息。你可以转动整个房间，也可以走近任何一位。
- **给你留的座位。** 按下 Play along（跟着演奏），接过一个声部，用电脑键盘、手指、鼠标或 MIDI 键盘来弹。练习时可以放慢速度，或者反复播放几个小节。
- **现场编程。** 用 [Strudel](https://strudel.cc)（TidalCycles 的 JavaScript 版本）编写模式，编辑器可以边播放边改。每行代码下面都能看到它奏出的音符。效果器、钢琴卷帘和 Hydra 着色器视觉都跟随音乐。[现场编程详细介绍](https://github.com/linxule/mcp-music-studio/blob/main/docs/live-coding.md)（英文）
- **拿来就写的声音。** 十套鼓组，还有二十五种乐器、人声、地方和房间，从钉枪到太阳风。都可以免费用在你自己的音乐里，其中一些需要注明作者。[听十二个短例子](https://music-studio.linxule.com/listen)（英文）
- **音乐视频和舞台作品。** 模式代码可以画画、对每个音符做出反应、响应点按，还能跟着音乐的节奏念出台词。指南的 gallery 里有一部短片、一段念白二重奏，还有一个会作曲的“生命游戏”。
- **一起演奏。** 实时会话（live session）会让同一个播放器一直开着。AI 会读取你刚才的操作，把它的回应放到同一个播放器里，从下一小节开始。推子、打击垫和手机的动作都能变成控制器。[一起演奏详细介绍](https://github.com/linxule/mcp-music-studio/blob/main/docs/playing-together.md)（英文）
- **保存和分享。** 乐谱可以存成音频或 MIDI，模式可以存成音频、视频、MIDI 或乐谱。作品小到能装进一个链接时，回复里会附上打开完整播放器的链接。更长的作品，AI 会提议生成托管链接，你同意就行，也可以自己提出。链接有效期 30 天，拿到链接的人都能打开作品。

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars-dark.gif"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars.gif" alt="一行乐谱，每个小节下面是它的 ABC 字母。音乐在播放，正在发声的音符是红色。有人在空着的第四小节下面写入 E2 C2 D4，五线谱上随即出现音符，接着被演奏出来。" width="800"></picture>

播放器里的一份乐谱。按下 Edit the notation（编辑乐谱），就可以在小节下面直接写。播放时五线谱也会跟着变。

<img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/washing-up.png" alt="现场编程播放器，作品名为 Washing Up。上方是键盘、颤音琴、低音提琴和架子鼓；下方是四行代码，每行代码下面是它奏出的音符。正在发声的部分是红色。底部有暂停、slower、faster、Play along 和 Save。" width="800">

播放器里的一段模式。播放时就可以改代码。

## 工具

| 工具 | 功能 |
|------|--------------|
| `play-sheet-music` | 绘制并播放用 ABC 记谱法写成的乐谱 |
| `play-live-pattern` | 为 Strudel 代码打开现场编程播放器，也可以作为实时会话 |
| `get-session` | 读取实时会话里发生的事，或者等待聆听者按下 Pass |
| `update-session` | 在下一小节或乐句处，把新代码换进实时会话的播放器 |
| `get-music-guide` | ABC 记谱法参考：语法、乐器、风格、流派 |
| `get-strudel-guide` | Strudel 参考：音色、效果、视觉、舞台、gallery 作品 |
| `search-music-docs` | 按用途查找 Strudel 函数、配方或音色 |
| `analyze-harmony` | 识别和弦名称、判断调性、构建和弦进行 |
| `convert-abc-to-strudel` | 把乐谱连同所有声部变成 Strudel 模式 |
| `create-share-link` | 把作品托管 30 天，返回一个任何人都能打开的链接 |

参数、提示词和播放器自带的工具：[工具与提示词](https://github.com/linxule/mcp-music-studio/blob/main/docs/tools.md)（英文）。

## 在自己的电脑上运行

智能体问你时，选择“在我自己的电脑上运行”。如果想手动添加，把这条命令填进你的应用：

```bash
npx -y mcp-music-studio --stdio
```

播放器仍会从网上获取乐器和 Strudel 编辑器。Claude Code、Claude Desktop、Codex、Antigravity、VS Code、Cursor 等客户端的手动配置方法，以及渲染模式和 HTTP 模式：[安装与客户端配置](https://github.com/linxule/mcp-music-studio/blob/main/docs/install.md)（英文）。

## 更多

- [更新日志](https://github.com/linxule/mcp-music-studio/blob/main/CHANGELOG.md)（英文）
- [开发](https://github.com/linxule/mcp-music-studio/blob/main/docs/development.md)（英文）
- [隐私政策](https://music-studio.linxule.com/privacy)。播放不会把你的作品存进分享数据库。实时会话会保留日志，直到最后一次活动后两小时；念白内容会缓存 30 天。能把音乐装进 URL 的链接，数据就带在链接本身里。请不要在乐谱、代码、标题或念白中写入隐私信息。`create-share-link` 只在你提出要求时才会托管作品。
- [报告问题](https://github.com/linxule/mcp-music-studio/issues)

## 致谢与许可证

本项目 fork 自 Anthropic 的 [MCP ext-apps](https://github.com/modelcontextprotocol/ext-apps) 中的 [Sheet Music Server](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/sheet-music-server) 示例（MIT）。现场编程使用 [Strudel](https://codeberg.org/uzu/strudel)，乐谱使用 [abc2svg](https://chiselapp.com/user/moinejf/repository/abc2svg)，着色器视觉使用 [hydra-synth](https://hydra.ojack.xyz)。录制的乐器来自[艾奥瓦大学乐器采样库](https://theremin.music.uiowa.edu/MIS.html)和 [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE)。

以 AGPL-3.0-or-later 授权。原始 MIT 声明见 [LICENSES/MIT.txt](https://github.com/linxule/mcp-music-studio/blob/main/LICENSES/MIT.txt)。对应源代码见 [SOURCE.md](https://github.com/linxule/mcp-music-studio/blob/main/SOURCE.md)，依赖与音频授权见 [THIRD_PARTY_NOTICES.md](https://github.com/linxule/mcp-music-studio/blob/main/THIRD_PARTY_NOTICES.md)。你创作的音乐不会自动套用本软件的许可证。
