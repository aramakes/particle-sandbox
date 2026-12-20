# Three.js WebGPU Particle Playground

**Date:** 2026-12-20
**Status:** Implemented
**Route:** `/playground`

## Pitch

A new, isolated playground route at `/playground` that renders a GPU-computed particle
emitter using Three.js WebGPU and TSL (Three Shading Language). Unlike the existing
cellular-automata sandbox at `/`, this playground focuses on real-time 3D particle
physics computed entirely on the GPU.

## Requirements

- **TSL-based GPU compute particle emitter** — particles are simulated on the GPU using
  Three.js TSL compute shaders, with no CPU fallback.
- **No WebGL fallback** — the playground requires WebGPU. Browsers without WebGPU support
  show a clear message instead of silently degrading.
- **3 preset physics modes:**
  1. **Gravity** — particles fall under gravity with drag.
  2. **Vortex** — particles orbit around a central axis with tangential force.
  3. **Flocking** — particles exhibit boids-like flocking behaviour (cohesion, alignment,
     separation).
- **Sliders:** particle count, particle lifetime, and color ramp (gradient stops).
- **Out of scope:** mobile optimization, WebGL fallback, video export.

## Architecture

```
app/playground/page.tsx          — Next.js route (server component wrapper)
components/Playground.tsx        — React UI: canvas + controls (client component)
sim/playground/presets.ts        — Pure: physics mode definitions & parameters
sim/playground/ramp.ts           — Pure: color ramp interpolation
sim/playground/emitter.ts        — Pure: particle emitter spawn math
sim/playground/renderer.ts       — Three.js WebGPU + TSL compute renderer
sim/playground/*.test.ts         — Unit tests for pure logic
```

## Pure Logic Modules

### `presets.ts`

Defines the three physics modes as pure data + functions:

- `PhysicsMode` type: `'gravity' | 'vortex' | 'flocking'`
- `PRESETS`: record of mode → display name, description, default params
- `modeAcceleration(mode, position, velocity, time, params)` — pure function computing
  acceleration for a particle given its state. This is the CPU-testable mirror of the
  TSL compute shader logic.

### `ramp.ts`

Color ramp utilities:

- `RampStop` type: `{ t: number; color: [r, g, b] }` (t in 0..1, color 0..1 floats)
- `sampleRamp(stops, t)` — linear interpolation between stops, clamped at ends
- `normalizeStops(stops)` — sorts by `t`, validates range
- `RAMP_PRESETS` — a few named gradients (e.g. "ember", "ocean", "aurora")

### `emitter.ts`

Particle spawn math:

- `spawnParticle(index, count, seed)` — deterministic pseudo-random position/velocity
  within a sphere, using a seeded PRNG so tests are reproducible
- `lifetimeAt(index, baseLifetime, variance, seed)` — per-particle lifetime jitter

## TSL Compute Shader

The renderer (`renderer.ts`) uses Three.js WebGPURenderer with TSL compute nodes:

- A `storage` buffer holds particle positions, velocities, ages, and lifetimes.
- A compute node updates each particle each frame using the active mode's acceleration
  (mirroring `modeAcceleration`).
- A render node draws particles as points/sprites with color sampled from the ramp
  based on age/lifetime ratio.

## Testing Strategy

Unit tests cover the pure modules (`presets.ts`, `ramp.ts`, `emitter.ts`) using
`node:test` + `tsx`, matching the existing test setup. The Three.js renderer is not
unit-tested (requires a GPU/WebGPU context); it is verified via `npm run build` and
manual inspection.

## Out of Scope

- Mobile optimization (desktop-first layout)
- WebGL fallback (WebGPU required)
- Video export
