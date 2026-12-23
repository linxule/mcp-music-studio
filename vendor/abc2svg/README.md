# abc2svg 1.23.8, unmodified

The official source files of abc2svg by Jean-François Moine, released 20 December 2026.

- Source: https://chiselapp.com/user/moinejf/repository/abc2svg, tag `v1.23.8`
- Archive: `https://chiselapp.com/user/moinejf/repository/abc2svg/tarball/v1.23.8/abc2svg-v1.23.8.tar.gz`, SHA-256 `44cd416fdef1624be0ae31cf96bede2f689f61b4dfe55dfb1e829ce22adb9cd9`
- Licence: LGPL-3.0-or-later (`COPYING.LESSER`, `COPYING`). The music font inside `font.js` is under the SIL Open Font License 1.1 (`OFL.txt`).

Do not edit these files. `SHA256SUMS` lists what they were, and `scripts/build-engine.mjs` refuses to build from anything else. What we need to be different is done from outside, in `src/score/engine.ts`.

## Why a copy

The npm package stopped at 1.22.1 in 2022. The project itself is active.

## Updating

Fetch a newer tag, replace the files, run `cd vendor/abc2svg && shasum -a 256 core/* font.js version.txt > SHA256SUMS`, then `bun run test`. Look at the pages as well: about one core fix in four repairs a recent one.
