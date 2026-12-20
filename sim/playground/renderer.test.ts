import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TSL, WGSLNodeBuilder, type ComputeNode } from 'three/webgpu';
import { RESPAWN_CHANNELS, RESPAWN_MIN_LIFETIME, RESPAWN_SEED_PRIMES } from './emitter';
import { resolveParams } from './presets';
import { buildParticleCompute } from './renderer';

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

  // Minimal renderer stub sufficient for Three.js WGSLNodeBuilder offline codegen.
  const rendererStub = {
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
    getDrawingBufferSize: () => ({ x: 1, y: 1, width: 1, height: 1 }),
    getOutputColorSpace: () => 'srgb',
    currentToneMapping: 0,
    outputColorSpace: 'srgb',
    _nodes: { getForRender: () => ({}) },
  };

  type ComputeWGSLBuilder = {
    compute: ComputeNode;
    computeShader?: string;
    build: () => void;
  };
  const builder = new WGSLNodeBuilder(
    compute as unknown as ConstructorParameters<typeof WGSLNodeBuilder>[0],
    rendererStub as unknown as ConstructorParameters<typeof WGSLNodeBuilder>[1],
  ) as unknown as ComputeWGSLBuilder;
  builder.compute = compute;
  builder.build();
  return { compute, wgsl: builder.computeShader ?? '' };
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

test('GPU compute WGSL keeps flocking separation unit-normalized and u32 index math typed', () => {
  const { wgsl } = compileComputeWGSL(4);
  assert.match(wgsl, /\( \( instanceIndex \+ 1u \) % object\.nodeUniform\d+ \)/);
  assert.match(wgsl, /normalize\( nodeConst\d+ \)/);
  assert.doesNotMatch(wgsl, /normalize\( nodeConst\d+ \) \/ /);
});
