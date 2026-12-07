# bejewel

A bright arcade match-3 puzzle inspired by [Bejeweled 3](https://en.wikipedia.org/wiki/Bejeweled_3),
built with vanilla JS + canvas. No frameworks, no build step, no audio or image assets —
everything (graphics, sound, icons) is generated in code. Plays fully offline as a PWA.

**Play:** https://jeffehobbs.github.io/bejewel/

## Rules

Swap two adjacent gems to form a line of 3 or more of the same color. Matched gems
explode, gems above fall down, and new gems rain in from above — falling gems can form
new matches for cascade chains (each cascade level multiplies the wave score, up to ×10).

Special gems follow the Bejeweled 3 rules (per Wikipedia):

| Match | Gem | Effect when activated |
|---|---|---|
| 4 in a row | **Flame Gem** | Explodes, destroying the 8 gems surrounding it (3×3) |
| L / T / + shape | **Star Gem** | Destroys all gems in its row and column |
| 5 in a row | **Hyper Cube** | When swapped, detonates all gems of the swapped color |
| 6+ in a row | **Supernova Gem** | Destroys its row and column plus a 3×3 area |

Specials are colorless: they cannot be color-matched, but swapping one with *any* adjacent
gem always fires it, and any special caught in another special's blast chain-fires too.
A Hyper Cube caught in a blast detonates all gems of a random color; swapping two Hyper
Cubes destroys the entire board.

If the board runs out of valid moves it reshuffles automatically.

## Modes

- **Classic** — endless relaxed play; your best score is saved.
- **Arcade** — 60-second score attack (Lightning-mode style); best score is saved.

## Controls

- **Drag / swipe** a gem toward a neighbor to swap, or
- **Tap** one gem then **tap** an adjacent gem.
- Keyboard: arrow keys move a cursor, Space/Enter selects, arrows swap while selected.
- **HINT** button (or just wait ~5s) highlights a valid move.
- SFX and music can be toggled in the footer; preferences persist.

## Technical notes

- `engine.js` — pure, deterministic match-3 logic (seeded mulberry32 RNG). UMD module;
  no DOM access. `trySwap()` returns a list of steps (`activate` / `clear` / `fall`)
  that the renderer animates.
- `script.js` — canvas renderer: pre-rendered gem sprites, particle bursts, screen shake,
  beam/flash effects, combo banners, starfield background, pointer + keyboard input.
- `audio.js` — all sound synthesized with Web Audio (no assets): SFX plus a generative
  ambient chord loop. UMD module.
- `sw.js` + `manifest.webmanifest` — installable PWA; app-shell precache, font precache,
  network-first navigation with offline fallback.

## Development

```sh
node dev/logic-test.js   # headless engine test suite (68 checks)
python3 -m http.server   # then open http://localhost:8000
```

## Credits

Gameplay rules reference: [Bejeweled 3 — Wikipedia](https://en.wikipedia.org/wiki/Bejeweled_3)
(PopCap, 2010). Fan-made clone for fun; not affiliated with PopCap/EA.