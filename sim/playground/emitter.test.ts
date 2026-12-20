import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EMITTER, spawnParticle, spawnAll, ageRatio, isAlive, respawnLifetime, type EmitterConfig } from './emitter';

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
  assert.equal(respawnLifetime(0, config), 0.1);
  assert.equal(respawnLifetime(0.5, config), 0.2);
  assert.equal(respawnLifetime(1, config), 0.7);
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
