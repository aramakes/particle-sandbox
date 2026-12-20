export type PhysicsMode = 'gravity' | 'vortex' | 'flocking';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ModeParams {
  gravity: number;
  drag: number;
  vortexStrength: number;
  vortexRadius: number;
  flockCohesion: number;
  flockAlignment: number;
  flockSeparation: number;
  flockRadius: number;
}

export interface Preset {
  id: PhysicsMode;
  name: string;
  description: string;
  defaults: Partial<ModeParams>;
}

export const DEFAULT_PARAMS: ModeParams = {
  gravity: -9.8,
  drag: 0.1,
  vortexStrength: 6.0,
  vortexRadius: 3.0,
  flockCohesion: 0.5,
  flockAlignment: 0.8,
  flockSeparation: 1.2,
  flockRadius: 2.0,
};

export const PRESETS: Record<PhysicsMode, Preset> = {
  gravity: {
    id: 'gravity',
    name: 'Gravity',
    description: 'Particles fall under gravity with air drag.',
    defaults: { gravity: -9.8, drag: 0.1 },
  },
  vortex: {
    id: 'vortex',
    name: 'Vortex',
    description: 'Particles spiral around a central axis.',
    defaults: { vortexStrength: 6.0, vortexRadius: 3.0, drag: 0.05 },
  },
  flocking: {
    id: 'flocking',
    name: 'Flocking',
    description: 'Particles flock together like a school of fish.',
    defaults: { flockCohesion: 0.5, flockAlignment: 0.8, flockSeparation: 1.2, flockRadius: 2.0, drag: 0.2 },
  },
};

export const MODE_ORDER: PhysicsMode[] = ['gravity', 'vortex', 'flocking'];

export function resolveParams(mode: PhysicsMode, overrides?: Partial<ModeParams>): ModeParams {
  return { ...DEFAULT_PARAMS, ...PRESETS[mode].defaults, ...overrides };
}

function len(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function normalize(v: Vec3): Vec3 {
  const l = len(v);
  if (l < 1e-6) return { x: 0, y: 0, z: 0 };
  return scale(v, 1 / l);
}

export interface ParticleState {
  pos: Vec3;
  vel: Vec3;
}

export function modeAcceleration(
  mode: PhysicsMode,
  self: ParticleState,
  neighbors: ParticleState[],
  time: number,
  params: ModeParams,
): Vec3 {
  let acc: Vec3 = { x: 0, y: 0, z: 0 };

  if (mode === 'gravity') {
    acc.y += params.gravity;
  } else if (mode === 'vortex') {
    const r = Math.sqrt(self.pos.x * self.pos.x + self.pos.z * self.pos.z);
    if (r > 1e-4) {
      const tangent: Vec3 = { x: -self.pos.z / r, y: 0, z: self.pos.x / r };
      const falloff = Math.min(1, params.vortexRadius / Math.max(r, 0.1));
      acc = add(acc, scale(tangent, params.vortexStrength * falloff));
      const inward = normalize({ x: -self.pos.x, y: 0, z: -self.pos.z });
      acc = add(acc, scale(inward, params.vortexStrength * 0.3 * falloff));
    }
    acc.y += Math.sin(time * 2 + self.pos.x) * 0.5;
  } else if (mode === 'flocking') {
    let cohesion = { x: 0, y: 0, z: 0 };
    let alignment = { x: 0, y: 0, z: 0 };
    let separation = { x: 0, y: 0, z: 0 };
    let count = 0;

    for (const n of neighbors) {
      const d = sub(n.pos, self.pos);
      const dist = len(d);
      if (dist < 1e-6 || dist > params.flockRadius) continue;
      count++;
      cohesion = add(cohesion, d);
      alignment = add(alignment, n.vel);
      if (dist < params.flockRadius * 0.4) {
        separation = sub(separation, scale(normalize(d), 1 / dist));
      }
    }

    if (count > 0) {
      cohesion = scale(cohesion, 1 / count);
      alignment = scale(alignment, 1 / count);
      acc = add(acc, scale(cohesion, params.flockCohesion));
      acc = add(acc, scale(sub(alignment, self.vel), params.flockAlignment));
      acc = add(acc, scale(separation, params.flockSeparation));
    }
  }

  const speed = len(self.vel);
  if (speed > 1e-6 && params.drag > 0) {
    acc = sub(acc, scale(self.vel, params.drag));
  }

  return acc;
}
