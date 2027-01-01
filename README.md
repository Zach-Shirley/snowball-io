# Snowball.io

Roll a snowball across a melting ice floe. Pick up fresh snow to grow, ram smaller snowballs into the sea, and roll inward when the ice cracks under your weight.

**Play:** https://zach-shirley.github.io/snowball-io/

- **Grow by rolling.** White patches are fresh snow; you pick it up as you roll and leave bare blue ice behind. Snow slowly falls again.
- **Weight matters.** Bigger snowballs are slower but much harder to shove. A red ring marks anyone heavier than you.
- **Ram** to charge forward. Knock a snowball into the sea and some of its snow sticks to you.
- **Things frozen in the ice stick to you** until you fall in: 🛷 Sled (20% faster), ⚓ Anchor (shoved half as far), 🌲 Fir tree (shoves 60% harder), and a rare Life ring that floats you back onto the ice once (rivals can't use those). Knock a rival in and you take one of theirs. An arrow points to the nearest one you haven't got.
- **The floe melts** in from the edge, pushing the fight toward the middle.
- **The twist: heavy snowballs crack the ice.** Cracks chase the heaviest snowballs near the edge. A crack flashes for a couple of seconds, then opens, and the far side breaks off, drifts out to sea and tips under, taking anyone still on it. Roll inward, or hop it at speed.
- **Modes:** Timed (3 minutes; fall in and you roll back on; biggest at the bell wins) and Endless (one life; for your first 40 seconds (25 on Hard) the bots leave you alone; the floe shrinks to a core and refreezes).
- **Difficulty:** Easy (20 bots), Normal (30), Hard (40).
- **Maps:** Floe (one round floe) and Lagoon (a ring of ice round open water, with an island joined by three narrow bridges).
- **Daily:** one seeded Timed round per day, the same floe and bots for everyone, with its own best.
- **20 badges**, 11 of which unlock hats. Your scarf colour is yours to pick. Earn a hat and the end card lets you put it on there and then.
- **A short start card:** your snowball, Play, and one line that says which game it starts. Colours and hats open on their own card, and so do the mode, rivals and map, each with a picture.

Controls: mouse or WASD to roll, click or Space to ram, P to pause, M to mute. On a phone, drag anywhere to roll and tap RAM (or tap with a second finger).

Single-player against bots. No server, no accounts; progress is saved in your browser.

## Develop

```
npm install
npm run dev
npm test
npm run build
```

Vite + TypeScript, 2D canvas, Web Audio synth. No runtime dependencies.

All rights reserved; source is public to read.
