# MCP Music Studio

[English](https://github.com/linxule/mcp-music-studio/blob/main/README.md) · [简体中文](https://github.com/linxule/mcp-music-studio/blob/main/README.zh-CN.md) · [Français](https://github.com/linxule/mcp-music-studio/blob/main/README.fr.md) · **日本語**

[![npm](https://img.shields.io/npm/v/mcp-music-studio)](https://www.npmjs.com/package/mcp-music-studio) [![CI](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml) [![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](https://github.com/linxule/mcp-music-studio/blob/main/LICENSE)

チャットで音楽をお願いすると、バンドが来て演奏してくれます。誰が演奏しているかが見え、鳴っているあいだに音楽を変えられ、あなたの席もあります。

<a href="https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/everybody-loud.jpg" alt="鮮やかな赤い床に並ぶ約30の楽器を上から見たところ。弦楽器と管楽器が大きな輪をつくり、その中にグランドピアノ、ドラム、コントラバス、ギター、ビブラフォンがある。画面いっぱいに白い大きな文字で Everybody. Loud." width="800"></a>

[映像を見る（音声あり）](https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4)。楽器とその音は、プレイヤーのものです。映像のために、席の配置とカメラの動きは私たちが決めました。

Music Studio は MCP サーバーです。MCP は、AIアシスタントにツールを足すための標準です。Claude、Codex、Antigravity、Cursor など、対応したエージェントやチャットアプリならどれでも演奏できます。Claude、claude.ai、そのほか MCP Apps に対応したアプリでは、プレイヤーがチャット内に表示されます。Codex CLI や Claude Code などのターミナルでは、ブラウザでプレイヤーを開くリンクが届きます。長い作品のリンクは作品をオンラインに保存するので、AI が先に確認します。

## 使いはじめる

次の文を、お使いのエージェントに送ってください。Codex、Antigravity、Claude Code などは、どちらを使うか尋ねてから、自分で設定します。

```text
Music Studio の MCP サーバーを追加して、私のすべてのプロジェクトで使えるようにしてください。先に、どちらを使うか私に聞いてください。
- ホスト版、インストール不要: https://music-studio.linxule.com/mcp
- 自分のコンピュータで動かす。Node 20.11 以降が必要。ライブコードを先に実行して確かめてから聴かせてくれるのは、こちらだけ: npx -y mcp-music-studio --stdio (ターミナルでは --render-mode browser を付ける)
そのあと、弦楽器のゆったりしたワルツを一曲演奏してください。先に再起動が必要なら、再起動のあとに何と言えばよいか教えてください。
```

チャットアプリでは、自分で追加します。Claude と claude.ai では、Settings（設定）を開き、Connectors（コネクタ）からカスタムコネクタを追加して、`https://music-studio.linxule.com/mcp` を貼り付けます。

あとは、自分の言葉で音楽をお願いするだけです。たとえば：

- 「弦楽でゆっくりしたものを。一日が終わったから。」
- 「皿洗いしながら聴けるものを。」
- 「ブルースを。私の席も空けておいて。」

アカウントは不要です。ブラウザによっては、プレイヤーで一度 Play（再生）をタップするまで音が出ません。

## 作れるもの

- **楽譜。** ABC記譜法のスコアを楽譜として描き、本物の楽器を録音した音で演奏します。弦楽器、木管楽器、金管楽器、ピアノ、ギター、ハープ、打楽器があり、強弱は楽譜のとおりです。128種の楽器の残りは General MIDI の音で鳴ります。ロック、ジャズ、ボサノヴァなどのスタイルを足すと、バンドが加わります。[楽譜について](https://github.com/linxule/mcp-music-studio/blob/main/docs/sheet-music.md)（英語）
- **バンド。** Stage（ステージ）にはバイオリンからシタール、パイプオルガン、オルゴールまで、パートごとの楽器が並び、鳴っているところが、鍵盤の一つ、弦の一本まで光ります。楽譜の横にある名前を押すと、その奏者は休みます。部屋を回したり、好きな奏者に近づいたりできます。
- **あなたの席。** Play along（一緒に演奏）を押してパートを一つ引き受け、パソコンのキーボード、指、マウス、MIDIキーボードで弾けます。練習のあいだは、テンポを落としたり、数小節を繰り返したりできます。
- **ライブコーディング。** [Strudel](https://strudel.cc)（TidalCycles の JavaScript 版）のパターンを、再生しながら書き換えられるエディタで扱えます。コードの各行の下に、その行が鳴らす音が見えます。エフェクト、ピアノロール、Hydra のシェーダー映像が音楽に追従します。[ライブコーディングについて](https://github.com/linxule/mcp-music-studio/blob/main/docs/live-coding.md)（英語）
- **曲づくりのための音。** ドラムキットが10種類、楽器、声、場所、部屋の響きが25種類。タッカーの音から太陽風まであります。どれも自分の音楽に無料で使えます。作者名の表示が必要なものもあります。[短い例を12曲聴く](https://music-studio.linxule.com/listen)（英語）
- **ミュージックビデオとステージ作品。** パターンのコードは絵を描き、すべての音に反応し、タップに応え、音楽に合わせてセリフを話せます。ガイドのギャラリーには、短編映画、セリフのデュエット、作曲するライフゲームがあります。
- **一緒に演奏する。** ライブセッションでは、プレイヤーをひとつ開いたままにします。AI はあなたの操作を読み、同じプレイヤーに次の小節から返事を載せます。フェーダー、パッド、スマホの動きがコントロールになります。[一緒に演奏することについて](https://github.com/linxule/mcp-music-studio/blob/main/docs/playing-together.md)（英語）
- **保存と共有。** スコアは音声か MIDI に、パターンは音声、動画、MIDI、楽譜に保存できます。作品がリンクに収まる大きさなら、返信にフルプレイヤーを開くリンクがつきます。長い作品では、AI が保存先のリンクを提案したら承諾するか、自分から頼んでください。リンクは30日間有効で、リンクを知っている人なら誰でも作品を開けます。

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars-dark.gif"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars.gif" alt="1行の楽譜と、各小節の下に並ぶABCの文字。音楽が流れ、鳴っている音符は赤い。空の4小節目の下に E2 C2 D4 と書き込むと、五線譜に音符が現れ、続いて演奏される。" width="800"></picture>

プレイヤーで開いた楽譜です。Edit the notation（楽譜を編集）を押すと、小節の下に直接書けます。再生中でも五線譜がついてきます。

<img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/washing-up.png" alt="Washing Up という作品を開いたライブコーディングプレイヤー。上にキーボード、ビブラフォン、コントラバス、ドラム。下に4行のコードがあり、各行の下にその行が鳴らす音が並ぶ。鳴っているものは赤い。いちばん下に一時停止、slower、faster、Play along、Save。" width="800">

プレイヤーで開いたパターンです。再生しながらコードを変えられます。

## ツール

| ツール | できること |
|------|--------------|
| `play-sheet-music` | ABC記譜法で書いたスコアを描画し、再生する |
| `play-live-pattern` | Strudel コード用のライブコーディングプレイヤーを開く。ライブセッションにもできる |
| `get-session` | ライブセッションで起きたことを読む。聴いている人が Pass（手番を渡す）を押すまで待つこともできる |
| `update-session` | ライブセッションのプレイヤーのコードを、次の小節またはフレーズで新しいコードに差し替える |
| `get-music-guide` | ABC記譜法のリファレンス。構文、楽器、スタイル、ジャンル |
| `get-strudel-guide` | Strudel のリファレンス。サウンド、エフェクト、ビジュアル、ステージ、ギャラリー作品 |
| `search-music-docs` | Strudel の関数、レシピ、サウンドを、何をさせたいかから探す |
| `analyze-harmony` | コードに名前をつけ、キーを見つけ、進行を組み立てる |
| `convert-abc-to-strudel` | 楽譜を、すべての声部を含めて Strudel のパターンに変換する |
| `create-share-link` | 作品を30日間保存し、誰でも開けるリンクを返す |

パラメータ、プロンプト、プレイヤー自身のツール：[ツールとプロンプト](https://github.com/linxule/mcp-music-studio/blob/main/docs/tools.md)（英語）。

## 自分のコンピュータで動かす

エージェントに聞かれたら、「自分のコンピュータで動かす」を選んでください。手動で追加する場合は、アプリに次のコマンドを設定します。

```bash
npx -y mcp-music-studio --stdio
```

プレイヤーは、楽器と Strudel のエディタをウェブから取得します。Claude Code、Claude Desktop、Codex、Antigravity、VS Code、Cursor などの手動設定、レンダーモード、HTTP モード：[インストールとクライアント設定](https://github.com/linxule/mcp-music-studio/blob/main/docs/install.md)（英語）。

## その他

- [更新履歴](https://github.com/linxule/mcp-music-studio/blob/main/CHANGELOG.md)（英語）
- [開発](https://github.com/linxule/mcp-music-studio/blob/main/docs/development.md)（英語）
- [プライバシーポリシー](https://music-studio.linxule.com/privacy)。再生だけでは、作品は共有データベースに保存されません。ライブセッションは、最後の操作から2時間がたつまでログを残します。話したセリフは30日間キャッシュされます。音楽を URL に収めたリンクは、データがリンクそのものに入っています。スコア、コード、タイトル、セリフに個人情報を入れないでください。`create-share-link` は、頼んだときだけ作品を保存します。
- [問題を報告する](https://github.com/linxule/mcp-music-studio/issues)

## クレジットとライセンス

Anthropic の [MCP ext-apps](https://github.com/modelcontextprotocol/ext-apps) にある [Sheet Music Server](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/sheet-music-server) の例（MIT）からフォークしています。ライブコーディングは [Strudel](https://codeberg.org/uzu/strudel)、記譜は [abc2svg](https://chiselapp.com/user/moinejf/repository/abc2svg)、シェーダー映像は [hydra-synth](https://hydra.ojack.xyz) を使っています。録音された楽器は[アイオワ大学の楽器サンプル](https://theremin.music.uiowa.edu/MIS.html)と [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) のものです。

ライセンスは AGPL-3.0-or-later です。元の MIT ライセンスの表記は [LICENSES/MIT.txt](https://github.com/linxule/mcp-music-studio/blob/main/LICENSES/MIT.txt) にあります。対応するソースは [SOURCE.md](https://github.com/linxule/mcp-music-studio/blob/main/SOURCE.md)、依存関係と音声のライセンスは [THIRD_PARTY_NOTICES.md](https://github.com/linxule/mcp-music-studio/blob/main/THIRD_PARTY_NOTICES.md) を見てください。あなたが作った音楽に、ソフトウェアのライセンスが自動でかかることはありません。
