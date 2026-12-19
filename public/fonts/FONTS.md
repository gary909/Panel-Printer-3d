# Bundled fonts

Three.js `TextGeometry` loads `.typeface.json` files on demand from this folder.
Matching `.woff2` files in `preview/` are used only by the Font picker so each
font name can be previewed in its own face. Full licence texts and required
notices live in `licenses/`.

## Panel sans-serif families

| `.typeface.json` | Family | Weight | Upstream / conversion | Licence |
| --- | --- | --- | --- | --- |
| `roboto_regular.typeface.json` | Roboto | Regular 400 | Google Fonts Roboto v51 TTF → Typeface JSON | SIL OFL 1.1 |
| `roboto_bold.typeface.json` | Roboto | Bold 700 | Google Fonts Roboto v51 TTF → Typeface JSON | SIL OFL 1.1 |
| `inter_regular.typeface.json` | Inter | Regular 400 | Google Fonts Inter v21 TTF → Typeface JSON | SIL OFL 1.1 |
| `inter_bold.typeface.json` | Inter | Bold 700 | Google Fonts Inter v21 TTF → Typeface JSON | SIL OFL 1.1 |
| `ibm_plex_sans_regular.typeface.json` | IBM Plex Sans | Regular 400 | Google Fonts IBM Plex Sans v23 TTF → Typeface JSON | SIL OFL 1.1 |
| `ibm_plex_sans_bold.typeface.json` | IBM Plex Sans | Bold 700 | Google Fonts IBM Plex Sans v23 TTF → Typeface JSON | SIL OFL 1.1 |
| `barlow_regular.typeface.json` | Barlow | Regular 400 | Google Fonts Barlow v13 TTF → Typeface JSON | SIL OFL 1.1 |
| `barlow_bold.typeface.json` | Barlow | Bold 700 | Google Fonts Barlow v13 TTF → Typeface JSON | SIL OFL 1.1 |

The Typeface JSON conversion follows the MIT-licensed
[components-ai/typefaces](https://github.com/components-ai/typefaces) conversion
approach (see `licenses/ComponentsAI-Typefaces-MIT.txt`) and was run against the
current upstream TTFs so the fonts include common panel symbols (`° Ø ± Ω µ`).
Preview WOFF2 files are the corresponding Google Fonts web assets.

## Existing font families

| `.typeface.json` | Family | Weight | Licence / notes |
| --- | --- | --- | --- |
| `droid_sans_regular.typeface.json` | Droid Sans | Regular 400 | Apache 2.0; regenerated from authoritative Google Fonts TTF |
| `droid_sans_bold.typeface.json` | Droid Sans | Bold 700 | Apache 2.0; regenerated from authoritative Google Fonts TTF |
| `droid_serif_regular.typeface.json` | Droid Serif | Regular 400 | Apache 2.0; regenerated from authoritative Google Fonts TTF |
| `droid_serif_bold.typeface.json` | Droid Serif | Bold 700 | Apache 2.0; regenerated from authoritative Google Fonts TTF |
| `helvetiker_regular.typeface.json` | Helvetiker | Regular | MgOpen/Magenta licence; retained for existing projects |
| `helvetiker_bold.typeface.json` | Helvetiker | Bold | MgOpen/Magenta licence; retained for existing projects |
| `optimer_regular.typeface.json` | Optimer | Regular | MgOpen/Magenta licence; retained for existing projects |
| `optimer_bold.typeface.json` | Optimer | Bold | MgOpen/Magenta licence; retained for existing projects |
| `gentilis_regular.typeface.json` | Gentilis | Regular | SIL OFL 1.1 (Reserved Font Names: Gentium, SIL); retained for existing projects |
| `gentilis_bold.typeface.json` | Gentilis | Bold | SIL OFL 1.1 (Reserved Font Names: Gentium, SIL); retained for existing projects |

Helvetiker, Optimer and Gentilis originate from the font set distributed with
three.js. Their existing IDs are kept so saved projects continue to load.
Legacy fonts without a bundled preview WOFF2 display their picker label in the
normal UI font.

## Preview files

`preview/*.woff2` matches the file IDs above for Roboto, Inter, IBM Plex Sans,
Barlow, Droid Sans and Droid Serif. They are bundled so font previews work
offline in packaged Electron builds.

## Licence files

See `licenses/` for the complete licence texts and notices, including:

- `Roboto-OFL-1.1.txt`, `Inter-OFL-1.1.txt`, `IBMPlexSans-OFL-1.1.txt`, `Barlow-OFL-1.1.txt`
- `Droid-Apache-2.0.txt`
- `Helvetiker-Optimer-MgOpen-Licence.txt`, `Gentilis-OFL-1.1.txt`
- `ComponentsAI-Typefaces-MIT.txt`
- `three-MIT.txt`, `three-bvh-csg-MIT.txt`, `three-mesh-bvh-MIT.txt`, `fflate-MIT.txt`
- `Electron-MIT.txt`, `Chromium-Third-Party-Licences.html`

To add another open-source face, add its `.typeface.json` and optional preview
`.woff2`, register it in `TEXT_FONTS` in `src/text.js`, and add its licence and
upstream details here.
