# Credits

**The 3D world** in `web/` (title, journey, planets, lander, ring station, sound effects, narration
and styling) is by Harihara Srinivas T, first made for the Gno.land version of Yonder.

| What | Licence | Link |
|---|---|---|
| three.js | MIT | https://github.com/mrdoob/three.js |
| Stellar SDKs (`soroban-sdk`, `@stellar/stellar-sdk`) | Apache-2.0 | https://github.com/stellar |
| Varial's kit for websites (`@stellar/varial-sdk`) | Apache-2.0 | https://github.com/stellar/freighter |
| node-qrcode | MIT | https://github.com/soldair/node-qrcode |
| jsQR, which reads the codes people show each other | Apache-2.0 | https://github.com/cozmo/jsQR |
| Vite | MIT | https://github.com/vitejs/vite |
| TypeScript | Apache-2.0 | https://github.com/microsoft/TypeScript |
| Jost, the font (packaged by Fontsource) | SIL OFL 1.1 | https://github.com/indestructible-type/Jost |
| 3D gradient noise in the planet shaders (adapted, public technique) | MIT-style, after Inigo Quilez | https://iquilezles.org/articles/gradientnoise/ |
| Chapman function approximation in the title's atmosphere (public formula, own code) | formula by Christian Schüler, GPU Pro 3 | http://www.thetenthplanet.de/archives/4519 |

**Music.** Both pieces are by Scott Buckley, released under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). www.scottbuckley.com.au

- [Aphelion](https://www.scottbuckley.com.au/library/aphelion/) (`web/public/music/aphelion.m4a`), on the journey.
- [Simulacra](https://www.scottbuckley.com.au/2025/03/simulacra/) (`web/public/music/simulacra.m4a`), at the ring station.

We changed them to smaller files, and the site evens out their volume, fades between them and starts
the second one's climax as the asteroid strikes. The MIT licence of the code does not cover them.

**Sound effects** are synthesised in the browser.

**Voices.** The recordings in `web/public/voice/` are AI-generated speech, made with ElevenLabs on a
paid plan, which allows commercial use. They use three of its own default voices: George and Lily
(the stars and planets) and Daniel (the ship). No real person's voice was cloned or imitated.
`web/scripts/record.mjs` makes the recordings; the site needs no key. The MIT licence covers the
code; these recordings stay under ElevenLabs' own terms.

**Design references.** The interface and motion follow the visual language of stanza27.com (chapter
arc, bracket buttons, sound bars, ring cursor, paged scenes) and nasateamw.com (type, palette,
first-person narration, spacecraft-window opening). No code, images or text were taken from either.
