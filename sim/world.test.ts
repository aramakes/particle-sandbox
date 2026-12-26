// Unit tests for the simulation (World). Run: npm test
// The simulation is random, so behaviour tests use whole groups of particles and generous limits: they check what
// always happens, not exact positions. sim/smoke.ts covers the bigger set pieces (city, disasters, weather).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from './world';
import { ELEMENT_GROUPS, EMPTY, WALL, WATER, SAND, STEAM, FIRE, LAVA, WOOD, LEAF, SNOW, NUM_TYPES } from './elements';

const count = (w: World, t: number) => { let n = 0; for (let i = 0; i < w.size; i++) if (w.type[i] === t) n++; return n; };
const rows = (w: World, t: number) => { const r: number[] = []; for (let i = 0; i < w.size; i++) if (w.type[i] === t) r.push((i / w.w) | 0); return r; };
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const run = (w: World, frames: number) => { for (let f = 0; f < frames; f++) w.step(); };

test('place puts an element in a cell, ignores cells off the grid, and never paints over a wall', () => {
  const w = new World(10, 10);
  w.place(3, 4, SAND);
  assert.equal(w.type[4 * 10 + 3], SAND);
  assert.doesNotThrow(() => { w.place(-1, 0, SAND); w.place(10, 0, SAND); w.place(0, 10, SAND); });
  assert.equal(count(w, SAND), 1);
  w.place(5, 5, WALL);
  w.place(5, 5, WATER);
  assert.equal(w.type[5 * 10 + 5], WALL);
});

test('painting a solid fills the whole round brush, and nothing outside it', () => {
  const w = new World(40, 40);
  const r = 5;
  w.paint(20, 20, r, WALL);
  let inside = 0;
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    const d2 = (x - 20) ** 2 + (y - 20) ** 2;
    if (d2 < r * r) { inside++; assert.equal(w.type[y * 40 + x], WALL, `(${x},${y}) inside the brush`); }
    else assert.equal(w.type[y * 40 + x], EMPTY, `(${x},${y}) outside the brush`);
  }
  assert.equal(count(w, WALL), inside);
});

test('a solid paints over liquid, but liquid does not paint over a solid', () => {
  const w = new World(20, 20);
  w.place(10, 10, WATER);
  w.paint(10, 10, 1, WALL);
  assert.equal(w.type[10 * 20 + 10], WALL);
  w.place(5, 5, WOOD);
  w.paint(5, 5, 1, WATER);
  assert.equal(w.type[5 * 20 + 5], WOOD);
});

test('erasing with a filter only removes that element; without one it removes everything in the brush', () => {
  const w = new World(20, 20);
  w.paint(10, 10, 4, WALL); // walls reach x = 13 on row 10
  w.place(15, 10, SAND);
  const walls = count(w, WALL);
  w.erase(14, 10, 3, WALL); // the brush covers walls at x 12-13 and the sand at x 15
  assert.equal(count(w, SAND), 1, 'sand is not the filtered element, so it stays');
  assert.ok(count(w, WALL) < walls, 'walls under the brush are erased');
  w.erase(10, 10, 8, -1);
  assert.equal(count(w, WALL) + count(w, SAND), 0, 'no filter: everything under the brush goes');
});

test('clear empties the world and stops any disaster', () => {
  const w = new World(30, 30);
  w.paint(15, 15, 6, SAND);
  w.triggerFlood();
  w.clear();
  assert.equal(count(w, EMPTY), w.size);
  assert.equal(w.floodTimer, 0);
  assert.equal(w.quakeTimer, 0);
});

test('steam rises', () => {
  const w = new World(30, 40);
  for (let x = 10; x < 20; x++) w.place(x, 35, STEAM);
  const before = mean(rows(w, STEAM));
  run(w, 40);
  assert.ok(count(w, STEAM) > 0, 'steam lasts long enough to see');
  assert.ok(mean(rows(w, STEAM)) < before - 5, `steam should move up (rows ${before} → ${mean(rows(w, STEAM))})`);
});

test('a column of water spreads out across the floor', () => {
  const w = new World(40, 30);
  for (let y = 10; y < 30; y++) for (let x = 19; x < 21; x++) w.place(x, y, WATER);
  run(w, 300);
  const r = rows(w, WATER);
  assert.equal(r.length, 40, 'no water is lost');
  assert.ok(new Set(r).size <= 3, `water should lie flat (it covers ${new Set(r).size} rows)`);
});

test('sand sinks through water', () => {
  const w = new World(30, 30);
  for (let y = 20; y < 30; y++) for (let x = 0; x < 30; x++) w.place(x, y, WATER);
  for (let x = 10; x < 20; x++) w.place(x, 5, SAND);
  run(w, 200);
  assert.ok(mean(rows(w, SAND)) > mean(rows(w, WATER)), 'sand ends up below the water');
});

test('fire burns wood away', () => {
  const w = new World(30, 30);
  for (let x = 0; x < 30; x++) w.place(x, 29, WALL);
  for (let y = 22; y < 29; y++) for (let x = 10; x < 20; x++) w.place(x, y, WOOD);
  const before = count(w, WOOD);
  w.paint(15, 21, 3, FIRE);
  w.paint(9, 25, 2, FIRE);
  run(w, 600);
  assert.ok(count(w, WOOD) < before, `wood should burn (${before} → ${count(w, WOOD)})`);
});

test('autumn leaves drift down more slowly than sand', () => {
  const w = new World(60, 60);
  for (let x = 5; x < 25; x++) w.place(x, 2, SAND);
  for (let x = 35; x < 55; x++) w.place(x, 2, LEAF);
  run(w, 25);
  assert.ok(mean(rows(w, SAND)) > mean(rows(w, LEAF)) + 3, `sand row ${mean(rows(w, SAND))}, leaf row ${mean(rows(w, LEAF))}`);
});

test('snow drifts down more slowly than sand', () => {
  const w = new World(60, 60);
  for (let x = 5; x < 25; x++) w.place(x, 2, SAND);
  for (let x = 35; x < 55; x++) w.place(x, 2, SNOW);
  run(w, 25);
  assert.ok(mean(rows(w, SAND)) > mean(rows(w, SNOW)) + 3, `sand row ${mean(rows(w, SAND))}, snow row ${mean(rows(w, SNOW))}`);
});

test('snow floats on water and is never lost', () => {
  const w = new World(30, 30);
  for (let y = 15; y < 30; y++) for (let x = 0; x < 30; x++) w.place(x, y, WATER);
  for (let x = 5; x < 25; x++) w.place(x, 5, SNOW);
  run(w, 200);
  assert.equal(count(w, SNOW), 20, 'no snow is lost');
  assert.ok(mean(rows(w, SNOW)) < mean(rows(w, WATER)), 'snow stays on top of the water');
});

test('fire melts snow into water', () => {
  const w = new World(30, 30);
  for (let y = 18; y < 26; y++) for (let x = 10; x < 20; x++) w.place(x, y, SNOW);
  const before = count(w, SNOW);
  for (let k = 0; k < 6; k++) w.set(21 * 30 + 12 + k, FIRE); // fire embedded in the middle of the block
  run(w, 150);
  assert.ok(count(w, SNOW) < before, `fire should melt snow (${before} → ${count(w, SNOW)})`);
  assert.ok(count(w, WATER) + count(w, STEAM) > 0, 'melted snow becomes water');
});

test('lava melts snow on contact', () => {
  const w = new World(30, 30);
  for (let x = 10; x < 20; x++) w.place(x, 20, SNOW);
  for (let x = 10; x < 20; x++) w.place(x, 18, LAVA);
  run(w, 120);
  assert.ok(count(w, SNOW) < 10, `lava should melt the snow (${count(w, SNOW)} left)`);
});

test('a heatwave melts snow', () => {
  const w = new World(30, 30);
  for (let x = 5; x < 25; x++) w.place(x, 25, SNOW);
  w.heatwave = true;
  run(w, 800);
  assert.ok(count(w, SNOW) < 3, `a heatwave should melt the snow (${count(w, SNOW)} left)`);
});

test('snowfall weather covers the ground in snow', () => {
  const w = new World(40, 30);
  w.snow = true;
  run(w, 200);
  assert.ok(count(w, SNOW) > 50, `snowfall should pile up snow (only ${count(w, SNOW)})`);
});

test('every brush, run together for a while, only ever leaves real elements behind', () => {
  const w = new World(80, 60);
  const brushes = ELEMENT_GROUPS.flatMap((g) => g.items).map((b) => b.id);
  brushes.forEach((t, i) => w.paint(4 + (i % 10) * 8, 10 + ((i / 10) | 0) * 15, 3, t));
  for (let f = 0; f < 300; f++) {
    w.step();
    if (f % 50 === 0) w.paint(40, 5, 3, brushes[(f / 50) % brushes.length]);
  }
  for (let i = 0; i < w.size; i++) assert.ok(w.type[i] < NUM_TYPES, `cell ${i} has element ${w.type[i]}`);
});
