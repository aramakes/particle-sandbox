export interface SpawnState {
  pos: [number, number, number];
  vel: [number, number, number];
  lifetime: number;
}

export interface EmitterConfig {
  count: number;
  baseLifetime: number;
  lifetimeVariance: number;
  spawnRadius: number;
  speed: number;
  seed: number;
}

export const DEFAULT_EMITTER: EmitterConfig = {
  count: 2000,
  baseLifetime: 4.0,
  lifetimeVariance: 0.5,
  spawnRadius: 0.5,
  speed: 2.0,
  seed: 42,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInSphere(rng: () => number, radius: number): [number, number, number] {
  const u = rng();
  const v = rng();
  const w = rng();
  const theta = u * Math.PI * 2;
  const phi = Math.acos(2 * v - 1);
  const r = radius * Math.cbrt(w);
  const sinPhi = Math.sin(phi);
  return [r * sinPhi * Math.cos(theta), r * Math.cos(phi), r * sinPhi * Math.sin(theta)];
}

function randomDirection(rng: () => number): [number, number, number] {
  const u = rng();
  const v = rng();
  const theta = u * Math.PI * 2;
  const phi = Math.acos(2 * v - 1);
  const sinPhi = Math.sin(phi);
  return [sinPhi * Math.cos(theta), Math.cos(phi), sinPhi * Math.sin(theta)];
}

export function respawnLifetime(rngValue: number, config: EmitterConfig): number {
  return Math.max(0.1, config.baseLifetime + (rngValue * 2 - 1) * config.lifetimeVariance);
}

export function spawnParticle(index: number, config: EmitterConfig): SpawnState {
  const rng = mulberry32(config.seed + index * 7919);
  const pos = randomInSphere(rng, config.spawnRadius);
  const dir = randomDirection(rng);
  const speed = config.speed * (0.5 + rng() * 0.5);
  const vel: [number, number, number] = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
  const lifetime = respawnLifetime(rng(), config);
  return { pos, vel, lifetime };
}

export function spawnAll(config: EmitterConfig): SpawnState[] {
  const out: SpawnState[] = [];
  for (let i = 0; i < config.count; i++) out.push(spawnParticle(i, config));
  return out;
}

export function ageRatio(age: number, lifetime: number): number {
  if (lifetime <= 0) return 1;
  return Math.max(0, Math.min(1, age / lifetime));
}

export function isAlive(age: number, lifetime: number): boolean {
  return age < lifetime;
}
