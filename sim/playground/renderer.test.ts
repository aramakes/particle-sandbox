import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { TSL, WGSLNodeBuilder, type ComputeNode } from 'three/webgpu';
import {
  DEFAULT_EMITTER,
  RESPAWN_CHANNELS,
  RESPAWN_MIN_LIFETIME,
  RESPAWN_SEED_PRIMES,
  pcgHash,
  respawnRng,
  respawnSeed,
} from './emitter';
import { resolveParams } from './presets';
import { RAMP_PRESETS } from './ramp';
import { MAX_PARTICLES, buildParticleCompute, buildParticleObject } from './renderer';

type WgslValue = { kind: 'u32' | 'f32'; value: number };

// Evaluates the small u32/f32 expression subset emitted by Three.js TSL hash() and seed math.
function evalWgslExpr(
  expr: string,
  env: Record<string, WgslValue>,
  onF32Cast?: (rawU32: number) => void,
): WgslValue {
  const tokens = expr.match(/object\.nodeUniform\d+|[A-Za-z_]\w*|\d+\.\d+(?:[eE][+-]?\d+)?|\d+u?|>>|[()*+^,]/g) ?? [];
  assert.ok(tokens.length > 0, `empty WGSL expression: ${expr}`);
  let pos = 0;

  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  function parsePrimary(): WgslValue {
    const tok = take();
    assert.ok(tok !== undefined, `unexpected end of WGSL expression: ${expr}`);
    if (tok === '(') {
      const inner = parseBitXor();
      assert.equal(take(), ')', `expected ')' in WGSL expression: ${expr}`);
      return inner;
    }
    if (tok === 'f32') {
      assert.equal(take(), '(', `expected '(' after f32 in: ${expr}`);
      const arg = parseBitXor();
      assert.equal(take(), ')', `expected ')' after f32(...) in: ${expr}`);
      assert.equal(arg.kind, 'u32', `expected u32 argument to f32(...) in: ${expr}`);
      onF32Cast?.(arg.value);
      return { kind: 'f32', value: Math.fround(arg.value) };
    }
    if (/^\d+u$/.test(tok)) {
      return { kind: 'u32', value: Number(tok.slice(0, -1)) >>> 0 };
    }
    if (/^\d+\.\d+(?:[eE][+-]?\d+)?$/.test(tok)) {
      return { kind: 'f32', value: Math.fround(Number(tok)) };
    }
    const bound = env[tok];
    assert.ok(bound !== undefined, `unbound WGSL identifier "${tok}" in: ${expr}`);
    return bound;
  }

  function parseMul(): WgslValue {
    let left = parsePrimary();
    while (peek() === '*') {
      take();
      const right = parsePrimary();
      assert.equal(left.kind, right.kind, `type mismatch in '*' for: ${expr}`);
      left =
        left.kind === 'u32'
          ? { kind: 'u32', value: Math.imul(left.value, right.value) >>> 0 }
          : { kind: 'f32', value: Math.fround(left.value * right.value) };
    }
    return left;
  }

  function parseAdd(): WgslValue {
    let left = parseMul();
    while (peek() === '+') {
      take();
      const right = parseMul();
      assert.equal(left.kind, 'u32', `expected u32 '+' in: ${expr}`);
      assert.equal(right.kind, 'u32', `expected u32 '+' in: ${expr}`);
      left = { kind: 'u32', value: (left.value + right.value) >>> 0 };
    }
    return left;
  }

  function parseShift(): WgslValue {
    let left = parseAdd();
    while (peek() === '>>') {
      take();
      const right = parseAdd();
      assert.equal(left.kind, 'u32', `expected u32 '>>' in: ${expr}`);
      assert.equal(right.kind, 'u32', `expected u32 '>>' in: ${expr}`);
      left = { kind: 'u32', value: (left.value >>> (right.value & 31)) >>> 0 };
    }
    return left;
  }

  function parseBitXor(): WgslValue {
    let left = parseShift();
    while (peek() === '^') {
      take();
      const right = parseShift();
      assert.equal(left.kind, 'u32', `expected u32 '^' in: ${expr}`);
      assert.equal(right.kind, 'u32', `expected u32 '^' in: ${expr}`);
      left = { kind: 'u32', value: (left.value ^ right.value) >>> 0 };
    }
    return left;
  }

  const result = parseBitXor();
  assert.equal(pos, tokens.length, `unexpected token "${peek()}" in WGSL expression: ${expr}`);
  return result;
}

function extractWgslHashFn(wgsl: string): {
  fnName: string;
  evalHash: (seed: number) => { rawU32: number; f32: number };
} {
  const fnMatch = wgsl.match(/fn\s+(fn\d+)\s*\(\s*seed\s*:\s*u32\s*\)\s*->\s*f32\s*\{([\s\S]*?)\n\}/);
  assert.ok(fnMatch, 'expected compiled TSL hash() function in WGSL');
  const [, fnName, body] = fnMatch;
  const lets = [...body.matchAll(/let\s+([A-Za-z_]\w*)\s*=\s*([^;]+);/g)].map((m) => [m[1], m[2]] as const);
  const retMatch = body.match(/return\s+([^;]+);/);
  assert.ok(retMatch, `expected return statement in ${fnName}`);

  return {
    fnName,
    evalHash(seed: number) {
      const env: Record<string, WgslValue> = { seed: { kind: 'u32', value: seed >>> 0 } };
      for (const [name, rhs] of lets) {
        env[name] = evalWgslExpr(rhs, env);
      }
      let rawU32: number | null = null;
      const out = evalWgslExpr(retMatch[1], env, (u) => {
        rawU32 = u;
      });
      assert.equal(out.kind, 'f32', 'expected hash() to return f32');
      assert.notEqual(rawU32, null, 'expected hash() to cast final u32 result via f32(...)');
      return { rawU32: rawU32!, f32: out.value };
    },
  };
}

function extractCallArgs(wgsl: string, fnName: string): string[] {
  const needle = `${fnName}(`;
  const args: string[] = [];
  let from = 0;
  while (true) {
    const idx = wgsl.indexOf(needle, from);
    if (idx === -1) break;
    const prev = idx > 0 ? wgsl[idx - 1] : '';
    if (/[A-Za-z0-9_]/.test(prev)) {
      from = idx + needle.length;
      continue;
    }
    let depth = 1;
    let cur = idx + needle.length;
    while (cur < wgsl.length && depth > 0) {
      if (wgsl[cur] === '(') depth++;
      else if (wgsl[cur] === ')') depth--;
      cur++;
    }
    assert.equal(depth, 0, `unbalanced parens in call to ${fnName}`);
    args.push(wgsl.slice(idx + needle.length, cur - 1).trim());
    from = cur;
  }
  return args;
}

function makeRendererStub() {
  return {
    debug: { diagnostics: { keywords: false } },
    hasFeature: () => false,
    contextNode: TSL.context({}),
    backend: {
      isWebGPUBackend: true,
      hasFeature: () => false,
      getMaxAnisotropy: () => 1,
      compatibility: { hasCompatibility: () => true },
    },
    coordinateSystem: 2000,
    getDrawingBufferSize: (t?: { set?: (x: number, y: number) => unknown }) =>
      t?.set ? t.set(1, 1) : { x: 1, y: 1, width: 1, height: 1 },
    getSize: (t?: { set?: (x: number, y: number) => unknown }) =>
      t?.set ? t.set(1, 1) : { x: 1, y: 1, width: 1, height: 1 },
    getPixelRatio: () => 1,
    getRenderTarget: () => null,
    getOutputColorSpace: () => 'srgb',
    currentToneMapping: 0,
    outputColorSpace: 'srgb',
    shadowMap: { enabled: false },
    highPrecision: true,
    _nodes: { getForRender: () => ({}) },
    library: { fromMaterial: (m: unknown) => m },
  };
}

function compileComputeWGSL(maxParticles = 4): { compute: ComputeNode; wgsl: string } {
  const p = resolveParams('gravity');
  const compute = buildParticleCompute(
    {
      positions: TSL.instancedArray(new Float32Array(maxParticles * 3), 'vec3'),
      velocities: TSL.instancedArray(new Float32Array(maxParticles * 3), 'vec3'),
      ages: TSL.instancedArray(new Float32Array(maxParticles), 'float'),
      lifetimes: TSL.instancedArray(new Float32Array(maxParticles), 'float'),
    },
    {
      mode: TSL.uniform(0, 'uint'),
      time: TSL.uniform(0),
      frame: TSL.uniform(0, 'uint'),
      params: {
        gravity: TSL.uniform(p.gravity),
        drag: TSL.uniform(p.drag),
        vortexStrength: TSL.uniform(p.vortexStrength),
        vortexRadius: TSL.uniform(p.vortexRadius),
        flockCohesion: TSL.uniform(p.flockCohesion),
        flockAlignment: TSL.uniform(p.flockAlignment),
        flockSeparation: TSL.uniform(p.flockSeparation),
        flockRadius: TSL.uniform(p.flockRadius),
      },
      count: TSL.uniform(maxParticles, 'uint'),
      lifetime: TSL.uniform(4.0),
      lifetimeVariance: TSL.uniform(0.5),
    },
    maxParticles,
  );

  type ComputeWGSLBuilder = {
    compute: ComputeNode;
    computeShader?: string;
    build: () => void;
  };
  const builder = new WGSLNodeBuilder(
    compute as unknown as ConstructorParameters<typeof WGSLNodeBuilder>[0],
    makeRendererStub() as unknown as ConstructorParameters<typeof WGSLNodeBuilder>[1],
  ) as unknown as ComputeWGSLBuilder;
  builder.compute = compute;
  builder.build();
  return { compute, wgsl: builder.computeShader ?? '' };
}

function compileParticleObjectWGSL(count: number): {
  particles: THREE.Sprite;
  vertexShader: string;
  fragmentShader: string;
} {
  const particles = buildParticleObject(
    {
      positions: TSL.instancedArray(new Float32Array(4 * 3), 'vec3'),
      ages: TSL.instancedArray(new Float32Array(4), 'float'),
      lifetimes: TSL.instancedArray(new Float32Array(4), 'float'),
    },
    RAMP_PRESETS[0].stops.map((s) => TSL.uniform(new THREE.Color(...s.color))),
    count,
    MAX_PARTICLES,
  );
  type RenderWGSLBuilder = {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    vertexShader?: string;
    fragmentShader?: string;
    build: () => void;
  };
  const builder = new WGSLNodeBuilder(
    particles as unknown as ConstructorParameters<typeof WGSLNodeBuilder>[0],
    makeRendererStub() as unknown as ConstructorParameters<typeof WGSLNodeBuilder>[1],
  ) as unknown as RenderWGSLBuilder;
  builder.scene = new THREE.Scene();
  builder.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  builder.build();
  return {
    particles,
    vertexShader: builder.vertexShader ?? '',
    fragmentShader: builder.fragmentShader ?? '',
  };
}

test('buildParticleCompute returns a ComputeNode with the configured particle count', () => {
  const { compute } = compileComputeWGSL(16);
  assert.equal(compute.isComputeNode, true);
  assert.equal(compute.count, 16);
});

test('GPU compute WGSL uses frame-varying PCG hash with independent channels', () => {
  const { wgsl } = compileComputeWGSL(4);

  // Uses Three.js PCG32 hash constants rather than sin() hash
  assert.ok(wgsl.includes('747796405u'), 'expected PCG multiplier constant');
  assert.ok(wgsl.includes('2891336453u'), 'expected PCG increment constant');
  assert.ok(wgsl.includes('277803737u'), 'expected PCG output constant');
  assert.ok(!wgsl.includes('43758.5453'), 'must not use legacy sin()*43758.5453 hash');

  // Seed mixes both instanceIndex and a u32 frame uniform using shared primes
  const indexTerm = `instanceIndex * ${RESPAWN_SEED_PRIMES.index}u`;
  const frameTermPattern = new RegExp(`object\\.nodeUniform\\d+ \\* ${RESPAWN_SEED_PRIMES.frame}u`);
  assert.ok(wgsl.includes(indexTerm), 'respawn seed must include instanceIndex prime');
  assert.match(wgsl, frameTermPattern, 'respawn seed must include frame uniform prime');

  // All 7 respawn channels (pos xyz, vel xyz, lifetime) have distinct offsets
  for (const ch of Object.values(RESPAWN_CHANNELS)) {
    const offset = Math.imul(ch, RESPAWN_SEED_PRIMES.channel) >>> 0;
    assert.ok(wgsl.includes(`+ ${offset}u`), `missing channel ${ch} offset ${offset}u in WGSL`);
  }

  // Respawn lifetime clamps to RESPAWN_MIN_LIFETIME
  assert.ok(wgsl.includes(`, ${RESPAWN_MIN_LIFETIME} )`), 'expected minimum lifetime clamp in WGSL');
});

test('GPU compute WGSL respawns positions inside a sphere matching pointInSphere', () => {
  const { wgsl } = compileComputeWGSL(4);
  const posXOffset = Math.imul(RESPAWN_CHANNELS.posX, RESPAWN_SEED_PRIMES.channel) >>> 0;
  const posYOffset = Math.imul(RESPAWN_CHANNELS.posY, RESPAWN_SEED_PRIMES.channel) >>> 0;
  const posZOffset = Math.imul(RESPAWN_CHANNELS.posZ, RESPAWN_SEED_PRIMES.channel) >>> 0;

  // Radius uses spawnRadius * cbrt(max(rz, 0.0)) from posZ channel
  assert.match(wgsl, new RegExp(`max\\( fn\\d+\\([^\\n]*\\+ ${posZOffset}u \\) \\), 0\\.0 \\)`));
  assert.match(
    wgsl,
    new RegExp(`${DEFAULT_EMITTER.spawnRadius} \\* \\( sign\\( nodeConst\\d+ \\) \\* pow\\( abs\\( nodeConst\\d+ \\), 0\\.3333333333333333 \\) \\)`),
  );

  // cosPhi clamps posY mapped to [-1, 1] and sinPhi uses sqrt(1 - cosPhi^2)
  assert.match(
    wgsl,
    new RegExp(`clamp\\( \\( \\( fn\\d+\\([^\\n]*\\+ ${posYOffset}u \\) \\) \\* 2\\.0 \\) - 1\\.0 \\), -1\\.0, 1\\.0 \\)`),
  );
  assert.match(wgsl, /sqrt\( \( 1\.0 - \( nodeConst\d+ \* nodeConst\d+ \) \) \)/);

  // Azimuth theta scales posX channel by 2*pi and assigns spherical (r*sinPhi*cos, r*cosPhi, r*sinPhi*sin)
  assert.match(wgsl, new RegExp(`fn\\d+\\([^\\n]*\\+ ${posXOffset}u \\) \\) \\* 6\\.283185307179586`));
  assert.match(
    wgsl,
    /vec3<f32>\( \( \( nodeConst\d+ \* nodeConst\d+ \) \* cos\( nodeConst\d+ \) \), \( nodeConst\d+ \* nodeConst\d+ \), \( \( nodeConst\d+ \* nodeConst\d+ \) \* sin\( nodeConst\d+ \) \) \)/,
  );

  // Must not revert to the legacy cube-shaped respawn position formula
  assert.doesNotMatch(
    wgsl,
    new RegExp(`\\+ ${posXOffset}u \\) \\) - 0\\.5 \\)`),
  );
});

test('pcgHash and respawnRng numerically match compiled Three.js TSL hash() WGSL', () => {
  const { wgsl } = compileComputeWGSL(4);
  const { fnName, evalHash } = extractWgslHashFn(wgsl);

  // Verify direct uint32 and IEEE-754 float32 parity across boundaries (0xa0ef3361 -> 0xffffffc0) and spread seeds.
  const testSeeds = [0, 1, 2, 42, 0x7fffffff, 0x80000000, 0xa0ef3361, 0xfffffffe, 0xffffffff];
  for (let k = 0; k < 1024; k++) {
    testSeeds.push((Math.imul(k, 2654435761) + k) >>> 0);
  }
  let sawHighF32Round = false;
  for (const seed of testSeeds) {
    const gpu = evalHash(seed);
    const cpu = pcgHash(seed);
    assert.equal(cpu * 4294967296, gpu.rawU32, `uint32 parity mismatch for seed=${seed}`);
    assert.ok(Object.is(Math.fround(cpu), gpu.f32), `f32 parity mismatch for seed=${seed}`);
    if (gpu.rawU32 >= 0xffffff80) sawHighF32Round = true;
  }
  assert.ok(sawHighF32Round, 'expected seed sample covering f32 rounding edge (>= 0xffffff80)');

  // Verify all 7 compiled call-site seed expressions match respawnSeed() and respawnRng().
  const callArgs = extractCallArgs(wgsl, fnName);
  const channels = Object.values(RESPAWN_CHANNELS);
  assert.equal(callArgs.length, channels.length, `expected ${channels.length} calls to ${fnName}`);

  const frameUniformMatch = callArgs[0].match(/object\.nodeUniform\d+/);
  assert.ok(frameUniformMatch, 'expected frame uniform reference in compiled seed expression');
  const frameUniformName = frameUniformMatch[0];

  const matchedChannels = new Set<number>();
  for (const seedExpr of callArgs) {
    const channel = channels.find((ch) => {
      const offset = Math.imul(ch, RESPAWN_SEED_PRIMES.channel) >>> 0;
      return seedExpr.endsWith(`+ ${offset}u )`);
    });
    assert.notEqual(channel, undefined, `unmatched seed expression: ${seedExpr}`);
    matchedChannels.add(channel!);

    for (const [index, frame] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [17, 42],
      [9999, 123456],
      [0xffffffff, 0xffffffff],
    ] as const) {
      const evaluated = evalWgslExpr(seedExpr, {
        instanceIndex: { kind: 'u32', value: index >>> 0 },
        [frameUniformName]: { kind: 'u32', value: frame >>> 0 },
      });
      assert.equal(evaluated.kind, 'u32');
      assert.equal(evaluated.value, respawnSeed(index, frame, channel!));

      const gpu = evalHash(evaluated.value);
      const cpu = respawnRng(index, frame, channel!);
      assert.equal(cpu * 4294967296, gpu.rawU32);
      assert.ok(Object.is(Math.fround(cpu), gpu.f32));
    }
  }
  assert.equal(matchedChannels.size, channels.length);
});

test('GPU compute WGSL keeps flocking separation unit-normalized and u32 index math typed', () => {
  const { wgsl } = compileComputeWGSL(4);
  assert.match(wgsl, /\( \( instanceIndex \+ 1u \) % object\.nodeUniform\d+ \)/);
  const sepAssignments = wgsl.match(/nodeVar\d+ = \( nodeVar\d+ - normalize\( nodeConst\d+ \) \);/g) ?? [];
  assert.equal(sepAssignments.length, 8, 'expected all 8 neighbor slots to subtract unit normalize(d)');
  assert.doesNotMatch(wgsl, /normalize\([^;]*\)\s*\//, 'separation must not divide normalize(d) by distance');
});

test('buildParticleObject uses instanced Sprite so instanceIndex and sizeNode work in WebGPU', () => {
  const { particles, vertexShader, fragmentShader } = compileParticleObjectWGSL(123);
  assert.equal(particles.isSprite, true);
  assert.equal(particles.count, 123);
  assert.equal(particles.frustumCulled, false);

  assert.equal(compileParticleObjectWGSL(-5).particles.count, 0);
  assert.equal(compileParticleObjectWGSL(99999).particles.count, MAX_PARTICLES);

  // Vertex shader uses @builtin(instance_index), indexes positions, applies sizeNode, and passes flat varying.
  assert.match(vertexShader, /@builtin\( instance_index \) instanceIndex : u32/);
  assert.match(vertexShader, /nodeUniform\d+\.value\[ instanceIndex \]/);
  assert.match(vertexShader, /varyings\.nodeVarying\d+ = instanceIndex;/);
  assert.match(vertexShader, /vec2<f32>\( 0\.08 \)/);

  // Fragment shader reads ages and lifetimes indexed by the flat varying and clamps denominator to >= 0.1.
  assert.match(fragmentShader, /@interpolate\(flat, either\) nodeVarying\d+ : u32/);
  assert.match(fragmentShader, /max\( nodeUniform\d+\.value\[ nodeVarying\d+ \], 0\.1 \)/);
  assert.match(fragmentShader, /mix\( mix\(/);
});
