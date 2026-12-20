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

export function pointInSphere(u: number, v: number, w: number, radius: number): [number, number, number] {
  const theta = u * Math.PI * 2;
  const cosPhi = Math.max(-1, Math.min(1, 2 * v - 1));
  const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
  const r = radius * Math.cbrt(Math.max(0, w));
  return [r * sinPhi * Math.cos(theta), r * cosPhi, r * sinPhi * Math.sin(theta)];
}

function randomInSphere(rng: () => number, radius: number): [number, number, number] {
  return pointInSphere(rng(), rng(), rng(), radius);
}

function randomDirection(rng: () => number): [number, number, number] {
  const u = rng();
  const v = rng();
  const theta = u * Math.PI * 2;
  const phi = Math.acos(2 * v - 1);
  const sinPhi = Math.sin(phi);
  return [sinPhi * Math.cos(theta), Math.cos(phi), sinPhi * Math.sin(theta)];
}

export const RESPAWN_MIN_LIFETIME = 0.1;

export const RESPAWN_SEED_PRIMES = {
  index: 73856093,
  frame: 19349663,
  channel: 83492791,
} as const;

export const RESPAWN_CHANNELS = {
  posX: 0,
  posY: 1,
  posZ: 2,
  velX: 3,
  velY: 4,
  velZ: 5,
  lifetime: 6,
} as const;

export function clampParticleCount(count: number, maxCount: number): number {
  if (!Number.isFinite(count) || maxCount <= 0) return 0;
  return Math.max(0, Math.min(Math.floor(count), Math.floor(maxCount)));
}

export function respawnSeed(index: number, frame: number, channel: number): number {
  return (
    (Math.imul(index >>> 0, RESPAWN_SEED_PRIMES.index) +
      Math.imul(frame >>> 0, RESPAWN_SEED_PRIMES.frame) +
      Math.imul(channel >>> 0, RESPAWN_SEED_PRIMES.channel)) >>>
    0
  );
}

// Mirrors Three.js TSL's built-in PCG hash() (pcg-random.org) bit-for-bit in uint32 arithmetic.
export function pcgHash(seed: number): number {
  const u = seed >>> 0;
  const state = (Math.imul(u, 747796405) + 2891336453) >>> 0;
  const shift = ((state >>> 28) + 4) >>> 0;
  const word = Math.imul(((state >>> shift) ^ state) >>> 0, 277803737) >>> 0;
  const result = ((word >>> 22) ^ word) >>> 0;
  return result / 4294967296;
}

export function respawnRng(index: number, frame: number, channel: number): number {
  return pcgHash(respawnSeed(index, frame, channel));
}

export function respawnLifetime(rngValue: number, config: EmitterConfig): number {
  return Math.max(RESPAWN_MIN_LIFETIME, config.baseLifetime + (rngValue * 2 - 1) * config.lifetimeVariance);
}

export function respawnParticle(index: number, frame: number, config: EmitterConfig): SpawnState {
  const rx = respawnRng(index, frame, RESPAWN_CHANNELS.posX);
  const ry = respawnRng(index, frame, RESPAWN_CHANNELS.posY);
  const rz = respawnRng(index, frame, RESPAWN_CHANNELS.posZ);
  const vx = respawnRng(index, frame, RESPAWN_CHANNELS.velX);
  const vy = respawnRng(index, frame, RESPAWN_CHANNELS.velY);
  const vz = respawnRng(index, frame, RESPAWN_CHANNELS.velZ);
  const rl = respawnRng(index, frame, RESPAWN_CHANNELS.lifetime);
  return {
    pos: pointInSphere(rx, ry, rz, config.spawnRadius),
    vel: [(vx - 0.5) * config.speed, (vy - 0.5) * config.speed, (vz - 0.5) * config.speed],
    lifetime: respawnLifetime(rl, config),
  };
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
