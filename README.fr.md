# MCP Music Studio

[English](https://github.com/linxule/mcp-music-studio/blob/main/README.md) · [简体中文](https://github.com/linxule/mcp-music-studio/blob/main/README.zh-CN.md) · **Français** · [日本語](https://github.com/linxule/mcp-music-studio/blob/main/README.ja.md)

[![npm](https://img.shields.io/npm/v/mcp-music-studio)](https://www.npmjs.com/package/mcp-music-studio) [![CI](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/linxule/mcp-music-studio/actions/workflows/ci.yml) [![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](https://github.com/linxule/mcp-music-studio/blob/main/LICENSE)

Demandez de la musique dans un chat, et un groupe vient la jouer. Vous voyez qui joue, vous pouvez modifier la musique pendant qu'elle tourne, et une place vous attend.

<a href="https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/everybody-loud.jpg" alt="Une trentaine d'instruments vus d'en haut sur un sol rouge vif : cordes et vents en un grand cercle et, au milieu, un piano à queue, une batterie, une contrebasse, une guitare et un vibraphone. Par-dessus, en grandes lettres blanches : Everybody. Loud." width="800"></a>

[Voir le film, avec le son](https://github.com/linxule/mcp-music-studio/releases/download/v0.16.0/music-studio-0.16.mp4). Les instruments et leurs sons sont ceux du lecteur. Pour le film, nous avons choisi les places et déplacé la caméra nous-mêmes.

Music Studio est un serveur MCP. MCP est un protocole standard permettant d'ajouter des outils à un assistant IA ; tout agent et toute application de chat compatibles peuvent donc jouer : Claude, Codex, Antigravity, Cursor et bien d'autres. Dans Claude, claude.ai et les autres applications prenant en charge MCP Apps, le lecteur s'affiche dans le chat. Dans un terminal, par exemple avec Codex CLI ou Claude Code, vous obtenez un lien qui ouvre le lecteur dans votre navigateur ; pour un morceau plus long, l'IA demande d'abord votre accord, car ce lien enregistre le morceau en ligne.

## Démarrage rapide

Envoyez ceci à votre agent. Codex, Antigravity, Claude Code et d'autres vous demandent quelle version vous voulez, puis s'occupent de la configuration.

```text
Ajoute le serveur MCP Music Studio à ta configuration, pour tous mes projets. Demande-moi d'abord lequel je veux :
- hébergé, rien à installer : https://music-studio.linxule.com/mcp
- sur mon ordinateur, avec Node 20.11 ou plus récent ; c'est le seul à exécuter le code de live coding pour le vérifier avant que je l'entende : npx -y mcp-music-studio --stdio (dans un terminal, ajoute --render-mode browser)
Ensuite, joue-moi une valse lente pour cordes. Si je dois d'abord te redémarrer, dis-moi ce que je devrai te dire après.
```

Dans une application de chat, vous ajoutez le serveur vous-même. Dans Claude et claude.ai, ouvrez Paramètres, puis Connecteurs, ajoutez un connecteur personnalisé et collez `https://music-studio.linxule.com/mcp`.

Demandez ensuite de la musique avec vos propres mots, par exemple :

- « Quelque chose de lent pour cordes. La journée est finie. »
- « De quoi faire la vaisselle. »
- « Un blues. Laisse-moi une place. »

Aucun compte n'est requis. Votre navigateur peut bloquer le son jusqu'à ce que vous appuyiez une première fois sur Play dans le lecteur.

## Ce que vous pouvez créer

- **Partitions.** Des partitions en notation ABC, affichées sous forme de partition et jouées, avec les nuances écrites, sur des enregistrements de vrais instruments : cordes, bois, cuivres, piano, guitare, harpe et percussions. Des sons General MIDI jouent le reste des 128 instruments. Ajoutez un style, comme rock, jazz ou bossa, et un groupe vous rejoint. [En savoir plus sur les partitions](https://github.com/linxule/mcp-music-studio/blob/main/docs/sheet-music.md) (en anglais)
- **Le groupe.** Le Stage montre un instrument pour chaque partie, du violon au sitar, à l'orgue d'église ou à la boîte à musique, et ce qui sonne s'allume, jusqu'à la touche et à la corde. Appuyez sur un nom à côté de la partition, et ce musicien se tait. Vous pouvez faire tourner la salle et vous approcher de chacun.
- **Une place pour vous.** Appuyez sur Play along (jouer avec le groupe) et prenez la place d'un musicien, avec le clavier de l'ordinateur, un doigt, la souris ou un clavier MIDI. Ralentissez la musique ou répétez quelques mesures pour l'apprendre.
- **Live coding.** Des motifs dans [Strudel](https://strudel.cc), la version JavaScript de TidalCycles, dans un éditeur modifiable pendant la lecture. Sous chaque ligne de code, vous voyez les notes qu'elle joue. Effets, piano rolls et visuels de shaders Hydra suivent la musique. [En savoir plus sur le live coding](https://github.com/linxule/mcp-music-studio/blob/main/docs/live-coding.md) (en anglais)
- **Des sons pour composer.** Dix batteries et vingt-cinq instruments, voix, lieux et salles, de l'agrafeuse au vent solaire. Tous sont libres d'emploi dans votre propre musique ; certains demandent que l'on cite leur auteur. [Écouter douze courts exemples](https://music-studio.linxule.com/listen) (en anglais)
- **Clips et pièces scéniques.** Le code peut dessiner, réagir à chaque note, répondre au toucher et prononcer des répliques en mesure avec la musique. La galerie du guide propose un court-métrage, un duo parlé et un Jeu de la vie qui compose.
- **Jouer ensemble.** Une session en direct garde un lecteur unique ouvert. L'IA lit ce que vous avez fait et place sa réponse dans le même lecteur, au début de la mesure suivante. Faders, pads et mouvements de votre téléphone deviennent des contrôleurs. [Jouer ensemble : en savoir plus](https://github.com/linxule/mcp-music-studio/blob/main/docs/playing-together.md) (en anglais)
- **Garder et partager.** Enregistrez une partition en audio ou en MIDI, et un motif en audio, en vidéo, en MIDI ou en partition. Quand un morceau est assez petit pour tenir dans un lien, la réponse inclut un lien ouvrant le lecteur complet. Pour un morceau plus long, acceptez le lien vers une copie enregistrée que l'IA vous propose, ou demandez-le. Il est valable 30 jours, et toute personne qui l'a peut ouvrir le morceau.

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars-dark.gif"><img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/under-the-bars.gif" alt="Une ligne de partition, avec ses lettres sous chaque mesure. La musique joue, et chaque note est rouge tant qu'elle sonne. Quelqu'un écrit E2 C2 D4 sous la quatrième mesure, vide ; les notes apparaissent sur la portée, puis elles sont jouées." width="800"></picture>

Une partition dans le lecteur. Appuyez sur Edit the notation (modifier la notation) et écrivez sous les mesures. La portée suit, même pendant la lecture.

<img src="https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/washing-up.png" alt="Le lecteur de live coding avec un morceau intitulé Washing Up. En haut, un clavier, un vibraphone, une contrebasse et une batterie ; en bas, quatre lignes de code et, sous chacune, les notes qu'elle joue. Ce qui sonne est en rouge. En bas : pause, slower, faster, Play along et Save." width="800">

Un motif dans le lecteur. Vous pouvez modifier le code pendant qu'il joue.

## Outils

| Outil | Description |
|------|--------------|
| `play-sheet-music` | Affiche et joue une partition écrite en notation ABC |
| `play-live-pattern` | Ouvre un lecteur de live coding pour du code Strudel, avec session en direct optionnelle |
| `get-session` | Lit les événements d'une session en direct, ou attend que l'auditeur appuie sur Pass |
| `update-session` | Remplace le code dans le lecteur d'une session à la mesure ou phrase suivante |
| `get-music-guide` | Guide de référence pour la notation ABC : syntaxe, instruments, styles, genres |
| `get-strudel-guide` | Guide de référence pour Strudel : sons, effets, visuels, Stage, pièces de la galerie |
| `search-music-docs` | Trouve une fonction Strudel, une recette ou un son d'après ce qu'il doit faire |
| `analyze-harmony` | Identifie les accords, détecte la tonalité, construit des progressions |
| `convert-abc-to-strudel` | Convertit une partition, avec toutes ses voix, en motif Strudel |
| `create-share-link` | Enregistre un morceau pendant 30 jours et renvoie un lien accessible à tous |

Paramètres, prompts et outils intégrés aux lecteurs : [outils et prompts](https://github.com/linxule/mcp-music-studio/blob/main/docs/tools.md) (en anglais).

## Lancer le serveur en local

Quand votre agent vous pose la question, choisissez « sur mon ordinateur ». Pour l'ajouter à la main, donnez cette commande à votre application :

```bash
npx -y mcp-music-studio --stdio
```

Le lecteur va toujours chercher ses instruments et l'éditeur Strudel sur le web. Configuration manuelle pour Claude Code, Claude Desktop, Codex, Antigravity, VS Code, Cursor et autres environnements, modes de rendu et mode HTTP : [installation et configuration client](https://github.com/linxule/mcp-music-studio/blob/main/docs/install.md) (en anglais).

## En savoir plus

- [Journal des modifications](https://github.com/linxule/mcp-music-studio/blob/main/CHANGELOG.md) (en anglais)
- [Développement](https://github.com/linxule/mcp-music-studio/blob/main/docs/development.md) (en anglais)
- [Politique de confidentialité](https://music-studio.linxule.com/privacy). La lecture simple n'enregistre pas votre morceau dans la base de partage. Une session en direct conserve son historique pendant deux heures après la dernière activité, et les répliques parlées restent en cache 30 jours. Les liens qui intègrent la musique dans l'URL la transportent directement dans celle-ci. Ne mettez aucune information privée dans les partitions, le code, les titres ou les répliques parlées. `create-share-link` ne stocke une création que si vous le demandez.
- [Signaler un problème](https://github.com/linxule/mcp-music-studio/issues)

## Crédits et licence

Issu d'un fork de l'exemple [Sheet Music Server](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/sheet-music-server) de [MCP ext-apps](https://github.com/modelcontextprotocol/ext-apps) par Anthropic (MIT). Le live coding repose sur [Strudel](https://codeberg.org/uzu/strudel), la notation sur [abc2svg](https://chiselapp.com/user/moinejf/repository/abc2svg) et les visuels de shaders sur [hydra-synth](https://hydra.ojack.xyz). Les instruments enregistrés viennent des [échantillons d'instruments de l'Université de l'Iowa](https://theremin.music.uiowa.edu/MIS.html) et de [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE).

Sous licence AGPL-3.0-or-later. Les mentions MIT d'origine se trouvent dans [LICENSES/MIT.txt](https://github.com/linxule/mcp-music-studio/blob/main/LICENSES/MIT.txt). Consultez [SOURCE.md](https://github.com/linxule/mcp-music-studio/blob/main/SOURCE.md) pour le code source correspondant et [THIRD_PARTY_NOTICES.md](https://github.com/linxule/mcp-music-studio/blob/main/THIRD_PARTY_NOTICES.md) pour les licences des dépendances et des éléments audio. La musique que vous créez n'est pas automatiquement soumise à la licence du logiciel.
