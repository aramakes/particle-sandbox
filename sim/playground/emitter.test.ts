import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EMITTER,
  RESPAWN_CHANNELS,
  RESPAWN_MIN_LIFETIME,
  RESPAWN_SEED_PRIMES,
  spawnParticle,
  spawnAll,
  ageRatio,
  isAlive,
  clampParticleCount,
  pcgHash,
  respawnSeed,
  respawnRng,
  respawnLifetime,
  respawnParticle,
  type EmitterConfig,
} from './emitter';

test('spawnParticle is deterministic for the same seed and index', () => {
  const a = spawnParticle(0, DEFAULT_EMITTER);
  const b = spawnParticle(0, DEFAULT_EMITTER);
  assert.deepEqual(a, b);
});

test('spawnParticle produces different results for different indices', () => {
  const a = spawnParticle(0, DEFAULT_EMITTER);
  const b = spawnParticle(1, DEFAULT_EMITTER);
  assert.notDeepEqual(a.pos, b.pos);
});

test('spawnParticle positions are within the spawn radius', () => {
  const config: EmitterConfig = { ...DEFAULT_EMITTER, spawnRadius: 1.0 };
  for (let i = 0; i < 100; i++) {
    const p = spawnParticle(i, config);
    const dist = Math.sqrt(p.pos[0] ** 2 + p.pos[1] ** 2 + p.pos[2] ** 2);
    assert.ok(dist <= 1.0 + 1e-6, `particle ${i} at distance ${dist} exceeds radius`);
  }
});

test('spawnParticle lifetimes stay positive and within variance bounds', () => {
  const config: EmitterConfig = { ...DEFAULT_EMITTER, baseLifetime: 2.0, lifetimeVariance: 0.5 };
  for (let i = 0; i < 100; i++) {
    const p = spawnParticle(i, config);
    assert.ok(p.lifetime >= 1.5 - 1e-6, `lifetime ${p.lifetime} below bound`);
    assert.ok(p.lifetime <= 2.5 + 1e-6, `lifetime ${p.lifetime} above bound`);
  }
});

test('respawn lifetime formula stays within variance bounds', () => {
  const config: EmitterConfig = { ...DEFAULT_EMITTER, baseLifetime: 4.0, lifetimeVariance: 0.5 };
  for (let i = 0; i < 1000; i++) {
    const rng = (i * 0.618033988749895) % 1;
    const lifetime = respawnLifetime(rng, config);
    assert.ok(lifetime >= 3.5 - 1e-6, `lifetime ${lifetime} below bound for rng=${rng}`);
    assert.ok(lifetime <= 4.5 + 1e-6, `lifetime ${lifetime} above bound for rng=${rng}`);
  }
});

test('respawnLifetime clamps to minimum 0.1', () => {
  const config: EmitterConfig = { ...DEFAULT_EMITTER, baseLifetime: 0.2, lifetimeVariance: 0.5 };
  assert.equal(respawnLifetime(0, config), RESPAWN_MIN_LIFETIME);
  assert.equal(respawnLifetime(0.5, config), 0.2);
  assert.equal(respawnLifetime(1, config), 0.7);

  const zeroConfig: EmitterConfig = { ...DEFAULT_EMITTER, baseLifetime: 0, lifetimeVariance: 0 };
  assert.equal(respawnLifetime(0.5, zeroConfig), RESPAWN_MIN_LIFETIME);
});

test('respawnSeed varies across index, frame, and channel and wraps uint32 cleanly', () => {
  assert.notEqual(respawnSeed(0, 10, RESPAWN_CHANNELS.posX), respawnSeed(1, 10, RESPAWN_CHANNELS.posX));
  assert.notEqual(respawnSeed(5, 10, RESPAWN_CHANNELS.posX), respawnSeed(5, 11, RESPAWN_CHANNELS.posX));
  assert.notEqual(respawnSeed(5, 10, RESPAWN_CHANNELS.posX), respawnSeed(5, 10, RESPAWN_CHANNELS.lifetime));

  const wrapped = respawnSeed(0xffffffff, 0xffffffff, RESPAWN_CHANNELS.lifetime);
  assert.ok(Number.isInteger(wrapped) && wrapped >= 0 && wrapped <= 0xffffffff);
  assert.equal(respawnSeed(0, 0, RESPAWN_CHANNELS.posX), 0);
  assert.equal(respawnSeed(0, 0, RESPAWN_CHANNELS.posY), RESPAWN_SEED_PRIMES.channel);
});

test('pcgHash and respawnRng stay deterministic and within [0, 1)', () => {
  for (const seed of [0, 1, 42, 0x7fffffff, 0xffffffff]) {
    const h = pcgHash(seed);
    assert.ok(h >= 0 && h < 1, `pcgHash(${seed})=${h} out of [0, 1)`);
    assert.equal(h, pcgHash(seed));
  }
  for (let frame = 0; frame < 10; frame++) {
    for (let i = 0; i < 100; i++) {
      const r = respawnRng(i, frame, RESPAWN_CHANNELS.lifetime);
      assert.ok(Number.isFinite(r) && r >= 0 && r < 1, `respawnRng(${i}, ${frame})=${r} out of [0, 1)`);
    }
  }
});

test('respawnParticle produces distinct states across particles and across frames', () => {
  const config: EmitterConfig = { ...DEFAULT_EMITTER, baseLifetime: 4.0, lifetimeVariance: 0.5 };
  const frame10 = Array.from({ length: 16 }, (_, i) => respawnParticle(i, 10, config));

  // Same frame, different indices must differ in pos, vel, and lifetime
  assert.equal(new Set(frame10.map((p) => p.pos.join(','))).size, 16);
  assert.equal(new Set(frame10.map((p) => p.vel.join(','))).size, 16);
  assert.equal(new Set(frame10.map((p) => p.lifetime)).size, 16);

  // Same index, different frames must differ (time/frame-dependent)
  const particleAcrossFrames = Array.from({ length: 16 }, (_, f) => respawnParticle(0, f, config));
  assert.equal(new Set(particleAcrossFrames.map((p) => p.pos.join(','))).size, 16);
  assert.equal(new Set(particleAcrossFrames.map((p) => p.vel.join(','))).size, 16);
  assert.equal(new Set(particleAcrossFrames.map((p) => p.lifetime)).size, 16);

  // Position, velocity, and lifetime channels are independent (not reused from one rng)
  for (let i = 0; i < 16; i++) {
    const p = frame10[i];
    const normX = p.pos[0] / (config.spawnRadius * 2) + 0.5;
    const normVz = p.vel[2] / config.speed + 0.5;
    const normLife = (p.lifetime - (config.baseLifetime - config.lifetimeVariance)) / (2 * config.lifetimeVariance);
    assert.notEqual(normX, normVz);
    assert.notEqual(normX, normLife);
  }
});

test('respawnParticle stays within configured bounds and handles edge configs', () => {
  const config: EmitterConfig = { ...DEFAULT_EMITTER, baseLifetime: 0.2, lifetimeVariance: 0.5, spawnRadius: 0.5, speed: 2.0 };
  for (const frame of [0, 1, 0xfffffffe, 0xffffffff]) {
    for (let i = 0; i < 50; i++) {
      const p = respawnParticle(i, frame, config);
      for (const c of p.pos) assert.ok(c >= -0.5 && c < 0.5, `pos component ${c} out of range`);
      for (const c of p.vel) assert.ok(c >= -1.0 && c < 1.0, `vel component ${c} out of range`);
      assert.ok(p.lifetime >= RESPAWN_MIN_LIFETIME && p.lifetime <= 0.7, `lifetime ${p.lifetime} out of range`);
    }
  }
});

test('clampParticleCount clamps negative, non-finite, fractional, and oversized counts', () => {
  assert.equal(clampParticleCount(-5, 10000), 0);
  assert.equal(clampParticleCount(Number.NaN, 10000), 0);
  assert.equal(clampParticleCount(Number.POSITIVE_INFINITY, 10000), 0);
  assert.equal(clampParticleCount(Number.NEGATIVE_INFINITY, 10000), 0);
  assert.equal(clampParticleCount(42.9, 10000), 42);
  assert.equal(clampParticleCount(20000, 10000), 10000);
  assert.equal(clampParticleCount(10, 0), 0);
});

test('spawnAll returns the requested count', () => {
  const config: EmitterConfig = { ...DEFAULT_EMITTER, count: 50 };
  const all = spawnAll(config);
  assert.equal(all.length, 50);
});

test('ageRatio is clamped to [0,1]', () => {
  assert.equal(ageRatio(0, 4), 0);
  assert.equal(ageRatio(2, 4), 0.5);
  assert.equal(ageRatio(4, 4), 1);
  assert.equal(ageRatio(10, 4), 1);
  assert.equal(ageRatio(-1, 4), 0);
});

test('ageRatio handles zero lifetime', () => {
  assert.equal(ageRatio(0, 0), 1);
});

test('isAlive checks age against lifetime', () => {
  assert.ok(isAlive(0, 4));
  assert.ok(isAlive(3.9, 4));
  assert.ok(!isAlive(4, 4));
  assert.ok(!isAlive(5, 4));
});
