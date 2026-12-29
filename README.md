# Particle Sandbox

A falling-sand game: paint sand, water, fire and walls, and watch them mix, burn, flow and grow.

**Play:** https://aramakes.github.io/particle-sandbox/ · **Watch:** [the ARA Makes video about it](https://youtu.be/w5TX0Nu4XVQ)

It's one of the [ARA Games](https://aramakes.github.io/ara-games/): it began on a page of Ara's notebook, and on ARA
Makes she checks whether the game matches it. The "← ARA Games" button in the top bar goes back to the hub.

## What's in it

- **Elements to paint:** sand, water, oil, acid, lava, fire, sparks, steam, ice, snow, stone, glass, metal, wood,
  walls, plants, seeds, autumn leaves, C4, roads, wires and generators. Wind is a brush too: it pushes everything along.
- **Weather:** rain, snowfall, wind in either direction, and a heatwave.
- **Natural disasters:** earthquakes, floods and volcanic eruptions.
- **Cities:** a whole city of buildings, roads and power lines, to flood, burn or shake.

| Key | Does |
|---|---|
| Space | Pause and carry on |
| `E` | Switch between painting and erasing |
| `[` and `]` | Smaller and bigger brush |
| `.` | One step at a time while paused |

## Run it

Needs Node.js 20 or later.

```
npm install
npm run dev          # play it at the address Next.js prints
npm test             # unit tests: the element tables and the simulation's behaviour
npm run test:smoke   # the headless smoke test: a whole city, weather and disasters
npm run build        # a static site in out/, served under /particle-sandbox/
```

Every push to `main` runs both kinds of test, builds the site and publishes it to GitHub Pages
([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)).

## What's where

| Path | What it is |
|---|---|
| `app/` | The Next.js page and global styles |
| `components/Sandbox.tsx` | The game screen: the canvas, tool bar, weather, disasters and keys |
| `sim/world.ts` | The simulation: every cell's movement, heat, burning, mixing and growth |
| `sim/elements.ts` | Each element's id, behaviour and colours |
| `sim/render.ts` | Drawing the world, with glow for fire and lava |
| `sim/structures.ts` | Buildings and city generation |
| `sim/*.test.ts` | Unit tests (`npm test`): every brush, the element tables, painting and erasing, and how elements move, burn and mix |
| `sim/smoke.ts` | The headless test: builds a city, then checks the main elements, weather and disasters behave |

## Rules

- "Ara" only: no full names, school or home anywhere in the code, the site or the commits.
- The games are for children: no ads, no purchases and no accounts.
- Analytics: uses cookie-free Cloudflare Web Analytics for aggregate traffic and performance metrics (page views, referrers, and Core Web Vitals). The game itself does not store personal information, and Cloudflare Web Analytics is designed to measure aggregate metrics without cookies, browser fingerprinting, or cross-site user profiles. Override the public site token at build time with `NEXT_PUBLIC_CF_BEACON_TOKEN` (or set it to an empty string to disable the beacon).
