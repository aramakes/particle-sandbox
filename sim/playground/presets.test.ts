import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PARAMS,
  MODE_ORDER,
  PRESETS,
  resolveParams,
  modeAcceleration,
  type ParticleState,
} from './presets';

test('all three physics modes are defined with names and descriptions', () => {
  assert.deepEqual(MODE_ORDER, ['gravity', 'vortex', 'flocking']);
  for (const id of MODE_ORDER) {
    const p = PRESETS[id];
    assert.ok(p.name.length > 0);
    assert.ok(p.description.length > 0);
  }
});

test('resolveParams merges defaults, preset defaults, and overrides in order', () => {
  const base = resolveParams('gravity');
  assert.equal(base.gravity, -9.8);
  assert.equal(base.drag, 0.1);

  const overridden = resolveParams('gravity', { gravity: -1.0 });
  assert.equal(overridden.gravity, -1.0);
  assert.equal(overridden.drag, 0.1);

  const vortex = resolveParams('vortex');
  assert.equal(vortex.vortexStrength, 6.0);
  assert.equal(vortex.drag, 0.05);
});

test('gravity mode accelerates downward and applies drag', () => {
  const params = resolveParams('gravity');
  const self: ParticleState = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const acc = modeAcceleration('gravity', self, [], 0, params);
  assert.ok(acc.y < 0, 'gravity should pull down');
  assert.equal(acc.x, 0);
  assert.equal(acc.z, 0);
});

test('gravity drag opposes velocity', () => {
  const params = resolveParams('gravity', { drag: 0.5 });
  const self: ParticleState = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 2, y: 0, z: 0 } };
  const acc = modeAcceleration('gravity', self, [], 0, params);
  assert.ok(acc.x < 0, 'drag should oppose +x velocity');
});

test('vortex mode produces tangential acceleration around the y-axis', () => {
  const params = resolveParams('vortex');
  const self: ParticleState = { pos: { x: 2, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const acc = modeAcceleration('vortex', self, [], 0, params);
  assert.ok(acc.z > 0, 'at +x, tangent should point +z');
  assert.ok(acc.x < 0, 'inward pull should point -x');
});

test('flocking mode attracts toward neighbor centroid', () => {
  const params = resolveParams('flocking', { flockSeparation: 0 });
  const self: ParticleState = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const neighbor: ParticleState = { pos: { x: 1, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const acc = modeAcceleration('flocking', self, [neighbor], 0, params);
  assert.ok(acc.x > 0, 'cohesion should pull toward neighbor at +x');
});

test('flocking mode separates from close neighbors', () => {
  const params = resolveParams('flocking', { flockCohesion: 0, flockAlignment: 0 });
  const self: ParticleState = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const close: ParticleState = { pos: { x: 0.1, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const acc = modeAcceleration('flocking', self, [close], 0, params);
  assert.ok(acc.x < 0, 'separation should push away from close neighbor');
});

test('flocking separation force is bounded regardless of neighbor distance', () => {
  const params = resolveParams('flocking', { flockCohesion: 0, flockAlignment: 0, drag: 0 });
  const self: ParticleState = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };

  for (const dist of [0.001, 0.01, 0.1, 0.5]) {
    const close: ParticleState = { pos: { x: dist, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
    const acc = modeAcceleration('flocking', self, [close], 0, params);
    const mag = Math.sqrt(acc.x * acc.x + acc.y * acc.y + acc.z * acc.z);
    assert.ok(
      mag <= params.flockSeparation + 1e-6,
      `separation magnitude ${mag} at dist ${dist} exceeds flockSeparation ${params.flockSeparation}`,
    );
  }
});

test('flocking ignores neighbors beyond the flock radius', () => {
  const params = resolveParams('flocking');
  const self: ParticleState = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const far: ParticleState = { pos: { x: 100, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  const acc = modeAcceleration('flocking', self, [far], 0, params);
  assert.equal(acc.x, 0);
  assert.equal(acc.y, 0);
  assert.equal(acc.z, 0);
});

test('default params are finite numbers', () => {
  for (const [k, v] of Object.entries(DEFAULT_PARAMS)) {
    assert.ok(Number.isFinite(v), `${k} should be finite`);
  }
});
