import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RAMP_PRESETS, normalizeStops, sampleRamp, rampToCss, type RampStop } from './ramp';

test('all ramp presets have at least two stops and valid colors', () => {
  assert.ok(RAMP_PRESETS.length >= 3);
  for (const ramp of RAMP_PRESETS) {
    assert.ok(ramp.stops.length >= 2, `${ramp.name} needs at least 2 stops`);
    const normalized = normalizeStops(ramp.stops);
    assert.equal(normalized[0].t, 0, `${ramp.name} should start at t=0`);
    assert.equal(normalized[normalized.length - 1].t, 1, `${ramp.name} should end at t=1`);
  }
});

test('sampleRamp returns exact colors at stop positions', () => {
  const stops: RampStop[] = [
    { t: 0, color: [1, 0, 0] },
    { t: 0.5, color: [0, 1, 0] },
    { t: 1, color: [0, 0, 1] },
  ];
  assert.deepEqual(sampleRamp(stops, 0), [1, 0, 0]);
  assert.deepEqual(sampleRamp(stops, 0.5), [0, 1, 0]);
  assert.deepEqual(sampleRamp(stops, 1), [0, 0, 1]);
});

test('sampleRamp interpolates linearly between stops', () => {
  const stops: RampStop[] = [
    { t: 0, color: [0, 0, 0] },
    { t: 1, color: [1, 1, 1] },
  ];
  const mid = sampleRamp(stops, 0.5);
  assert.ok(Math.abs(mid[0] - 0.5) < 1e-9);
  assert.ok(Math.abs(mid[1] - 0.5) < 1e-9);
  assert.ok(Math.abs(mid[2] - 0.5) < 1e-9);
});

test('sampleRamp clamps t outside [0,1]', () => {
  const stops: RampStop[] = [
    { t: 0, color: [1, 0, 0] },
    { t: 1, color: [0, 0, 1] },
  ];
  assert.deepEqual(sampleRamp(stops, -1), [1, 0, 0]);
  assert.deepEqual(sampleRamp(stops, 2), [0, 0, 1]);
});

test('normalizeStops sorts stops by t', () => {
  const stops: RampStop[] = [
    { t: 1, color: [0, 0, 1] },
    { t: 0, color: [1, 0, 0] },
  ];
  const sorted = normalizeStops(stops);
  assert.equal(sorted[0].t, 0);
  assert.equal(sorted[1].t, 1);
});

test('normalizeStops throws on invalid input', () => {
  assert.throws(() => normalizeStops([]));
  assert.throws(() => normalizeStops([{ t: 2, color: [0, 0, 0] }]));
  assert.throws(() => normalizeStops([{ t: 0.5, color: [2, 0, 0] }]));
});

test('rampToCss produces a valid CSS linear-gradient', () => {
  const css = rampToCss([
    { t: 0, color: [1, 0, 0] },
    { t: 1, color: [0, 0, 1] },
  ]);
  assert.match(css, /^linear-gradient\(90deg, #ff0000 0%, #0000ff 100%\)$/);
});
