# MCP Music Studio

**English** · [简体中文](https://github.com/linxule/mcp-music-studio/blob/main/README.zh-CN.md) · [Français](https://github.com/linxule/mcp-music-studio/blob/main/README.fr.md) · [日本語](https://github.com/linxule/mcp-music-studio/blob/main/README.ja.md)

[![npm](https://img.shields.io/npm/v/mcp-music-studio)](https://www.npmjs.com/package/mcp-music-studio) [![CI](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml) [![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](https://github.com/linxule/mcp-music-studio/blob/main/LICENSE)

Ask for music in a chat, and a band comes to play it. You see who plays, you can change the music while it runs, and there is a seat for you.

<a href="https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/everybody-loud.jpg" alt="About thirty instruments seen from above on a bright red floor: strings and winds in a wide ring, and inside it a grand piano, drums, a double bass, a guitar and a vibraphone. Across them, in large white letters: Everybody. Loud." width="800"></a>

[Watch the film, with sound](https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4). The instruments and their sounds are the player's own. For the film we chose the seats and moved the camera ourselves.

Music Studio is an MCP server. MCP is a standard way to give an AI assistant extra tools, so any agent or chat app that supports it can play: Claude, Codex, Antigravity, Cursor and many others. In Claude, claude.ai and other apps that support MCP Apps, the player appears in the chat. In a terminal, such as Codex CLI or Claude Code, you get a link that opens the player in your browser; for a longer piece, the AI asks first, because that link stores the piece online.

## Quick start

Send this to your agent. Codex, Antigravity, Claude Code and others ask which one you want, and set it up themselves.

```text
Add the Music Studio MCP server to yourself, for all my projects. Ask me first which one I want:
- hosted, nothing to install: https://music-studio.linxule.com/mcp
- on my computer, needs Node 20.11+, and only this one runs live code to check it before I hear it: npx -y mcp-music-studio --stdio (in a terminal, add --render-mode browser)
Then play me a slow waltz for strings. If I have to restart you first, tell me what to say to you afterwards.
```

In a chat app you add it yourself. In Claude and claude.ai, open Settings, then Connectors, add a custom connector, and paste `https://music-studio.linxule.com/mcp`.

Then ask for music in your own words, for example:

- "Something slow for strings, the day is done."
- "Something to wash up to."
- "A blues. Leave room for me."

You do not need an account. Your browser may hold back sound until you tap Play in the player once.

## What you can make

- **Sheet music.** Scores in ABC notation, drawn as sheet music and played on recordings of real strings, woodwinds, brass, piano, guitar, harp and percussion, soft or loud as the score asks. General MIDI sounds play the rest of its 128 instruments. Add a style, such as rock, jazz or bossa, and a band joins in. [More about sheet music](https://github.com/linxule/mcp-music-studio/blob/main/docs/sheet-music.md)
- **The band.** The Stage shows an instrument for every part, from a violin to a sitar, a church organ or a music box, and what sounds is lit, down to the key and the string. Press a name beside the music, and that player rests. You can turn the room and go up to anyone.
- **A seat for you.** Press Play along and take over a part, with your computer keyboard, a finger, the mouse or a MIDI keyboard. Slow the music down or repeat a few bars while you learn it.
- **Live coding.** Patterns in [Strudel](https://strudel.cc), the JavaScript version of TidalCycles, in an editor you can change while they play. Under each line of code you see the notes it makes. Effects, piano rolls and Hydra shader visuals follow the music. [More about live coding](https://github.com/linxule/mcp-music-studio/blob/main/docs/live-coding.md)
- **Sounds to write with.** Ten drum kits and twenty-five instruments, voices, places and rooms, from a staple gun to the solar wind. All are free to use in your own music, and some ask that you name their maker. [Hear twelve short examples](https://music-studio.linxule.com/listen)
- **Music videos and stage pieces.** Pattern code can draw, react to every note, respond to taps and speak lines in time with the music. The guide's gallery has a short film, a spoken duet and a Game of Life that composes.
- **Play together.** A live session keeps one player open. The AI reads what you did and puts its reply on the same player, starting at the next bar. Faders, pads and your phone's motion become controls. [More about playing together](https://github.com/linxule/mcp-music-studio/blob/main/docs/playing-together.md)
- **Keep and share.** Save a score as audio or MIDI, and a pattern as audio, video, MIDI or sheet music. When a piece is small enough to fit in a link, the reply includes a link that opens the full player. For a longer piece, say yes when the AI offers a stored link, or ask for one. It lasts 30 days, and anyone who has it can open the piece.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars-dark.gif"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars.gif" alt="One line of sheet music with its letters under each bar. The music plays, and each note is red while it sounds. Somebody writes E2 C2 D4 under the empty fourth bar; the notes appear on the staff, and then they are played." width="800"></picture>

A score in the player. Press Edit the notation and write under the bars. The staff follows, also while it plays.

<img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/washing-up.png" alt="The live-coding player with a piece called Washing Up. Above, a keyboard, a vibraphone, a double bass and a drum kit; below, four lines of code, and under each line the notes it makes. What sounds is red. At the foot: pause, slower, faster, Play along and Save." width="800">

A pattern in the player. You can change the code while it plays.

## Tools

| Tool | What it does |
|------|--------------|
| `play-sheet-music` | Draw and play a score written in ABC notation |
| `play-live-pattern` | Open a live-coding player for Strudel code, optionally as a live session |
| `get-session` | Read what happened in a live session, or wait until the person listening presses Pass |
| `update-session` | Swap new code into a live session's player on the next bar or phrase |
| `get-music-guide` | Reference for ABC notation: syntax, instruments, styles, genres |
| `get-strudel-guide` | Reference for Strudel: sounds, effects, visuals, stage, gallery pieces |
| `search-music-docs` | Find a Strudel function, a recipe or a sound by what it should do |
| `analyze-harmony` | Name chords, find the key, build progressions |
| `convert-abc-to-strudel` | Turn a score, with all its voices, into a Strudel pattern |
| `create-share-link` | Store a piece for 30 days and return a link anyone can open |

Parameters, prompts and the players' own tools: [tools and prompts](https://github.com/linxule/mcp-music-studio/blob/main/docs/tools.md).

## Run it on your computer

When your agent asks, choose "on my computer". To add it by hand, give your app this command:

```bash
npx -y mcp-music-studio --stdio
```

The player still gets its instruments and the Strudel editor from the web. Setup by hand for Claude Code, Claude Desktop, Codex, Antigravity, VS Code, Cursor and others, plus render modes and HTTP mode: [install and client setup](https://github.com/linxule/mcp-music-studio/blob/main/docs/install.md).

## More

- [Changelog](https://github.com/linxule/mcp-music-studio/blob/main/CHANGELOG.md)
- [Development](https://github.com/linxule/mcp-music-studio/blob/main/docs/development.md)
- [Privacy policy](https://music-studio.linxule.com/privacy). Playback does not save your piece in the share database. A live session keeps a log until two hours after its last activity, and spoken lines are cached for 30 days. Links that fit the music in the URL carry it in the link itself. Do not put private information in scores, code, titles or spoken lines. `create-share-link` stores a piece only when you ask.
- [Report an issue](https://github.com/linxule/mcp-music-studio/issues)

## Credits and license

Forked from the [Sheet Music Server](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/sheet-music-server) example in [MCP ext-apps](https://github.com/modelcontextprotocol/ext-apps) by Anthropic (MIT). Live coding uses [Strudel](https://codeberg.org/uzu/strudel), notation uses [abc2svg](https://chiselapp.com/user/moinejf/repository/abc2svg), and shader visuals use [hydra-synth](https://hydra.ojack.xyz). The recorded instruments come from the [University of Iowa Musical Instrument Samples](https://theremin.music.uiowa.edu/MIS.html) and [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE).

Licensed under AGPL-3.0-or-later. The original MIT notices are in [LICENSES/MIT.txt](https://github.com/linxule/mcp-music-studio/blob/main/LICENSES/MIT.txt). See [SOURCE.md](https://github.com/linxule/mcp-music-studio/blob/main/SOURCE.md) for the corresponding source and [THIRD_PARTY_NOTICES.md](https://github.com/linxule/mcp-music-studio/blob/main/THIRD_PARTY_NOTICES.md) for dependency and audio licensing. Music you make is not automatically licensed under the software license.
