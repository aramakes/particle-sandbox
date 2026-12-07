// Unit tests for the element tables. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NUM_TYPES, EMPTY, WIND, WATER, OIL, ACID, LAVA, SAND, METAL, WIRE, WOOD, ICE, GLASS, SNOW,
  KIND, DENSITY, CONDUCTIVE, FLOATS, FRAGILE, FLAMMABLE, K_NONE, K_LIQUID, K_POWDER,
  ELEMENT_GROUPS, ELEMENT_NAMES,
} from './elements';

const brushes = ELEMENT_GROUPS.flatMap((g) => g.items);

test('every brush has its own id, a name and a colour', () => {
  const ids = brushes.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length, 'an id is used by two brushes');
  for (const b of brushes) {
    assert.ok(b.id > EMPTY && b.id < NUM_TYPES, `${b.name}: id ${b.id} out of range`);
    assert.ok(b.name.trim().length > 0, `brush ${b.id} has no name`);
    assert.match(b.color, /^#[0-9a-f]{6}$/i, `${b.name}: colour ${b.color}`);
    assert.equal(ELEMENT_NAMES[b.id], b.name);
  }
});

test('every element except empty space and wind has a kind', () => {
  for (let t = 0; t < NUM_TYPES; t++) {
    if (t === EMPTY || t === WIND) assert.equal(KIND[t], K_NONE);
    else assert.notEqual(KIND[t], K_NONE, `element ${t} (${ELEMENT_NAMES[t] ?? 'unnamed'}) has no kind`);
  }
});

test('liquids layer by density: oil floats on water, acid sinks under it, lava under acid', () => {
  for (const t of [WATER, OIL, ACID, LAVA]) assert.equal(KIND[t], K_LIQUID);
  assert.ok(DENSITY[OIL] < DENSITY[WATER]);
  assert.ok(DENSITY[WATER] < DENSITY[ACID]);
  assert.ok(DENSITY[ACID] < DENSITY[LAVA]);
});

test('sand is a powder heavier than any liquid, so it sinks through them', () => {
  assert.equal(KIND[SAND], K_POWDER);
  for (const t of [WATER, OIL, ACID, LAVA]) assert.ok(DENSITY[SAND] > DENSITY[t]);
});

test('snow is a light powder that floats on water and does not burn', () => {
  assert.equal(KIND[SNOW], K_POWDER);
  assert.ok(DENSITY[SNOW] < DENSITY[WATER], 'snow should float on water');
  assert.ok(DENSITY[SNOW] > DENSITY[OIL], 'snow should sink through oil');
  assert.equal(FLAMMABLE[SNOW], 0);
});

test('electricity, floating, shattering and burning go to the right materials', () => {
  for (const t of [METAL, WIRE, WATER]) assert.equal(CONDUCTIVE[t], 1, `${ELEMENT_NAMES[t]} should conduct`);
  assert.equal(CONDUCTIVE[WOOD], 0);
  for (const t of [WOOD, ICE]) assert.equal(FLOATS[t], 1, `${ELEMENT_NAMES[t]} should float`);
  assert.equal(FRAGILE[GLASS], 1);
  assert.equal(FRAGILE[METAL], 0);
  assert.ok(FLAMMABLE[WOOD] > 0 && FLAMMABLE[OIL] > 0);
  assert.equal(FLAMMABLE[METAL], 0);
});
