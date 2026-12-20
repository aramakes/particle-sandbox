import * as THREE from 'three/webgpu';
import type { ComputeNode, StorageBufferNode, UniformNode } from 'three/webgpu';
const {
  Fn,
  If,
  instancedArray,
  instanceIndex,
  uniform,
  vec3,
  float,
  uint,
  hash,
  sin,
  cos,
  sqrt,
  cbrt,
  length,
  mix,
  clamp,
} = THREE.TSL;
import {
  spawnAll,
  clampParticleCount,
  DEFAULT_EMITTER,
  RESPAWN_CHANNELS,
  RESPAWN_MIN_LIFETIME,
  RESPAWN_SEED_PRIMES,
  type EmitterConfig,
} from './emitter';
import type { RampStop } from './ramp';
import { resolveParams, type ModeParams, type PhysicsMode } from './presets';

export interface PlaygroundSettings {
  mode: PhysicsMode;
  count: number;
  lifetime: number;
  ramp: RampStop[];
  paused: boolean;
}

export const MAX_PARTICLES = 10000;

export interface ParticleComputeBuffers {
  positions: StorageBufferNode<'vec3'>;
  velocities: StorageBufferNode<'vec3'>;
  ages: StorageBufferNode<'float'>;
  lifetimes: StorageBufferNode<'float'>;
}

export interface ParticleRenderBuffers {
  positions: StorageBufferNode<'vec3'>;
  ages: StorageBufferNode<'float'>;
  lifetimes: StorageBufferNode<'float'>;
}

export interface ParticleComputeUniforms {
  mode: UniformNode<'uint'>;
  time: UniformNode<'float'>;
  frame: UniformNode<'uint'>;
  params: Record<keyof ModeParams, UniformNode<'float'>>;
  count: UniformNode<'uint'>;
  lifetime: UniformNode<'float'>;
  lifetimeVariance: UniformNode<'float'>;
}

function modeToIndex(mode: PhysicsMode): number {
  return mode === 'gravity' ? 0 : mode === 'vortex' ? 1 : 2;
}

export function createRespawnRngNode(
  index: THREE.Node<'uint'>,
  frame: THREE.Node<'uint'>,
  channel: number,
): THREE.Node<'float'> {
  const channelOffset = Math.imul(channel >>> 0, RESPAWN_SEED_PRIMES.channel) >>> 0;
  const seed = index
    .mul(uint(RESPAWN_SEED_PRIMES.index))
    .add(frame.mul(uint(RESPAWN_SEED_PRIMES.frame)))
    .add(uint(channelOffset));
  return hash(seed);
}

export function createRespawnPosNode(
  rx: THREE.Node<'float'>,
  ry: THREE.Node<'float'>,
  rz: THREE.Node<'float'>,
  radius: THREE.Node<'float'>,
): THREE.Node<'vec3'> {
  const theta = rx.mul(float(Math.PI * 2));
  const cosPhi = clamp(ry.mul(2.0).sub(1.0), -1.0, 1.0);
  const sinPhi = sqrt(float(1.0).sub(cosPhi.mul(cosPhi)));
  const r = radius.mul(cbrt(rz.max(0.0)));
  return vec3(r.mul(sinPhi).mul(cos(theta)), r.mul(cosPhi), r.mul(sinPhi).mul(sin(theta)));
}

export function buildParticleCompute(
  buffers: ParticleComputeBuffers,
  uniforms: ParticleComputeUniforms,
  maxParticles: number = MAX_PARTICLES,
): ComputeNode {
  const { positions, velocities, ages, lifetimes } = buffers;
  const { mode, time, frame, params: P, count, lifetime, lifetimeVariance } = uniforms;
  const spawnRadius = float(DEFAULT_EMITTER.spawnRadius);
  const spawnSpeed = float(DEFAULT_EMITTER.speed);

  const computeParticles = Fn(() => {
    const i = instanceIndex;

    If(i.lessThan(count), () => {
      const pos = positions.element(i);
      const vel = velocities.element(i);
      const age = ages.element(i);
      const life = lifetimes.element(i);

      const newAge = age.add(float(0.016));

      If(newAge.greaterThan(life), () => {
        const rx = createRespawnRngNode(i, frame, RESPAWN_CHANNELS.posX);
        const ry = createRespawnRngNode(i, frame, RESPAWN_CHANNELS.posY);
        const rz = createRespawnRngNode(i, frame, RESPAWN_CHANNELS.posZ);
        const vx = createRespawnRngNode(i, frame, RESPAWN_CHANNELS.velX);
        const vy = createRespawnRngNode(i, frame, RESPAWN_CHANNELS.velY);
        const vz = createRespawnRngNode(i, frame, RESPAWN_CHANNELS.velZ);
        const rl = createRespawnRngNode(i, frame, RESPAWN_CHANNELS.lifetime);
        const newPos = createRespawnPosNode(rx, ry, rz, spawnRadius);
        const newVel = vec3(vx.sub(0.5), vy.sub(0.5), vz.sub(0.5)).mul(spawnSpeed);
        positions.element(i).assign(newPos);
        velocities.element(i).assign(newVel);
        ages.element(i).assign(float(0));
        lifetimes.element(i).assign(
          lifetime.add(rl.mul(2.0).sub(1.0).mul(lifetimeVariance)).max(RESPAWN_MIN_LIFETIME),
        );
      }).Else(() => {
        const acc = vec3(0.0, 0.0, 0.0);

        If(mode.equal(uint(0)), () => {
          acc.y.addAssign(P.gravity);
        }).ElseIf(mode.equal(uint(1)), () => {
          const r = length(vec3(pos.x, 0.0, pos.z));
          If(r.greaterThan(0.0001), () => {
            const tangent = vec3(pos.z.negate(), 0.0, pos.x).div(r);
            const falloff = clamp(P.vortexRadius.div(r.max(0.1)), 0.0, 1.0);
            acc.addAssign(tangent.mul(P.vortexStrength).mul(falloff));
            const inward = vec3(pos.x.negate(), 0.0, pos.z.negate()).normalize();
            acc.addAssign(inward.mul(P.vortexStrength).mul(falloff).mul(0.3));
          });
          acc.y.addAssign(sin(time.mul(2).add(pos.x)).mul(0.5));
        }).Else(() => {
          const cohesion = vec3(0.0, 0.0, 0.0);
          const alignment = vec3(0.0, 0.0, 0.0);
          const separation = vec3(0.0, 0.0, 0.0);
          const neighborCount = float(0);

          for (let k = 0; k < 8; k++) {
            const j = i.add(uint(k + 1)).mod(count);
            const otherPos = positions.element(j);
            const otherVel = velocities.element(j);
            const d = otherPos.sub(pos);
            const dist = length(d);
            If(dist.lessThan(P.flockRadius).and(dist.greaterThan(0.0001)), () => {
              neighborCount.addAssign(1);
              cohesion.addAssign(d);
              alignment.addAssign(otherVel);
              If(dist.lessThan(P.flockRadius.mul(0.4)), () => {
                separation.subAssign(d.normalize());
              });
            });
          }

          If(neighborCount.greaterThan(0), () => {
            cohesion.divAssign(neighborCount);
            alignment.divAssign(neighborCount);
            acc.addAssign(cohesion.mul(P.flockCohesion));
            acc.addAssign(alignment.sub(vel).mul(P.flockAlignment));
            acc.addAssign(separation.mul(P.flockSeparation));
          });
        });

        const speed = length(vel);
        If(speed.greaterThan(0.0001).and(P.drag.greaterThan(0)), () => {
          acc.subAssign(vel.mul(P.drag));
        });

        const newVel = vel.add(acc.mul(0.016));
        const newPos = pos.add(newVel.mul(0.016));

        velocities.element(i).assign(newVel);
        positions.element(i).assign(newPos);
        ages.element(i).assign(newAge);
      });
    });
  });

  return computeParticles().compute(maxParticles);
}

export function buildParticleObject(
  buffers: ParticleRenderBuffers,
  rampUniforms: UniformNode<'color'>[],
  count: number,
  maxParticles: number = MAX_PARTICLES,
): THREE.Sprite {
  const { positions, ages, lifetimes } = buffers;

  const colorAt = (t: THREE.Node<'float'>): THREE.Node<'vec3'> => {
    if (rampUniforms.length === 0) return vec3(1.0, 1.0, 1.0);
    let color: THREE.Node<'vec3'> = rampUniforms[0].rgb;
    for (let i = 0; i < rampUniforms.length - 1; i++) {
      const b = rampUniforms[i + 1];
      const stopT = float(i / (rampUniforms.length - 1));
      const nextT = float((i + 1) / (rampUniforms.length - 1));
      const f = clamp(t.sub(stopT).div(nextT.sub(stopT)), 0.0, 1.0);
      color = mix(color, b.rgb, f);
    }
    return color;
  };

  const material = new THREE.PointsNodeMaterial();
  material.positionNode = positions.element(instanceIndex);
  const ageRatio = clamp(
    ages.element(instanceIndex).div(lifetimes.element(instanceIndex).max(RESPAWN_MIN_LIFETIME)),
    0.0,
    1.0,
  );
  material.colorNode = colorAt(ageRatio);
  material.sizeNode = float(0.08);
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.AdditiveBlending;

  // WebGPU renders THREE.Points with instanceCount=1 (leaving instance_index=0) and 1px size.
  // THREE.Sprite with count uses instanced quads so instanceIndex and sizeNode both work.
  const particles = new THREE.Sprite(material);
  particles.count = clampParticleCount(count, maxParticles);
  particles.frustumCulled = false;
  return particles;
}

export class PlaygroundRenderer {
  private renderer: THREE.WebGPURenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private particles: THREE.Sprite | null = null;
  private positions: StorageBufferNode<'vec3'>;
  private velocities: StorageBufferNode<'vec3'>;
  private ages: StorageBufferNode<'float'>;
  private lifetimes: StorageBufferNode<'float'>;
  private modeUniform: UniformNode<'uint'>;
  private timeUniform: UniformNode<'float'>;
  private frameUniform: UniformNode<'uint'>;
  private paramsUniform: Record<keyof ModeParams, UniformNode<'float'>>;
  private rampUniforms: UniformNode<'color'>[];
  private countUniform: UniformNode<'uint'>;
  private lifetimeUniform: UniformNode<'float'>;
  private lifetimeVarianceUniform: UniformNode<'float'>;
  private computeNode: ComputeNode;
  private paused: boolean;
  private disposed = false;
  private rafId = 0;
  private clock = new THREE.Clock();

  constructor(canvas: HTMLCanvasElement, settings: PlaygroundSettings) {
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05070c);

    this.camera = new THREE.PerspectiveCamera(60, canvas.clientWidth / canvas.clientHeight, 0.1, 100);
    this.camera.position.set(0, 2, 8);
    this.camera.lookAt(0, 0, 0);

    const count = clampParticleCount(settings.count, MAX_PARTICLES);
    this.paused = settings.paused;
    this.countUniform = uniform(count, 'uint');
    this.lifetimeUniform = uniform(settings.lifetime);
    this.lifetimeVarianceUniform = uniform(DEFAULT_EMITTER.lifetimeVariance);
    this.timeUniform = uniform(0);
    this.frameUniform = uniform(0, 'uint');
    this.modeUniform = uniform(modeToIndex(settings.mode), 'uint');

    const params = resolveParams(settings.mode);
    this.paramsUniform = {
      gravity: uniform(params.gravity),
      drag: uniform(params.drag),
      vortexStrength: uniform(params.vortexStrength),
      vortexRadius: uniform(params.vortexRadius),
      flockCohesion: uniform(params.flockCohesion),
      flockAlignment: uniform(params.flockAlignment),
      flockSeparation: uniform(params.flockSeparation),
      flockRadius: uniform(params.flockRadius),
    };

    const emitterConfig: EmitterConfig = {
      ...DEFAULT_EMITTER,
      count,
      baseLifetime: settings.lifetime,
    };
    const spawned = spawnAll(emitterConfig);

    const posArray = new Float32Array(MAX_PARTICLES * 3);
    const velArray = new Float32Array(MAX_PARTICLES * 3);
    const ageArray = new Float32Array(MAX_PARTICLES);
    const lifeArray = new Float32Array(MAX_PARTICLES);

    for (let i = 0; i < count; i++) {
      const s = spawned[i];
      posArray[i * 3] = s.pos[0];
      posArray[i * 3 + 1] = s.pos[1];
      posArray[i * 3 + 2] = s.pos[2];
      velArray[i * 3] = s.vel[0];
      velArray[i * 3 + 1] = s.vel[1];
      velArray[i * 3 + 2] = s.vel[2];
      ageArray[i] = 0;
      lifeArray[i] = s.lifetime;
    }

    this.positions = instancedArray(posArray, 'vec3');
    this.velocities = instancedArray(velArray, 'vec3');
    this.ages = instancedArray(ageArray, 'float');
    this.lifetimes = instancedArray(lifeArray, 'float');

    this.rampUniforms = settings.ramp.map((s) => uniform(new THREE.Color(...s.color)));

    this.computeNode = buildParticleCompute(
      {
        positions: this.positions,
        velocities: this.velocities,
        ages: this.ages,
        lifetimes: this.lifetimes,
      },
      {
        mode: this.modeUniform,
        time: this.timeUniform,
        frame: this.frameUniform,
        params: this.paramsUniform,
        count: this.countUniform,
        lifetime: this.lifetimeUniform,
        lifetimeVariance: this.lifetimeVarianceUniform,
      },
      MAX_PARTICLES,
    );
    this.setupRender();
  }

  private setupRender() {
    this.particles = buildParticleObject(
      {
        positions: this.positions,
        ages: this.ages,
        lifetimes: this.lifetimes,
      },
      this.rampUniforms,
      this.countUniform.value,
      MAX_PARTICLES,
    );
    this.scene.add(this.particles);
  }

  setSettings(settings: PlaygroundSettings) {
    const params = resolveParams(settings.mode);
    const count = clampParticleCount(settings.count, MAX_PARTICLES);
    this.paused = settings.paused;
    this.modeUniform.value = modeToIndex(settings.mode);
    this.paramsUniform.gravity.value = params.gravity;
    this.paramsUniform.drag.value = params.drag;
    this.paramsUniform.vortexStrength.value = params.vortexStrength;
    this.paramsUniform.vortexRadius.value = params.vortexRadius;
    this.paramsUniform.flockCohesion.value = params.flockCohesion;
    this.paramsUniform.flockAlignment.value = params.flockAlignment;
    this.paramsUniform.flockSeparation.value = params.flockSeparation;
    this.paramsUniform.flockRadius.value = params.flockRadius;
    this.lifetimeUniform.value = settings.lifetime;
    this.countUniform.value = count;
    if (this.particles) {
      this.particles.count = count;
    }

    settings.ramp.forEach((s, i) => {
      if (this.rampUniforms[i]) {
        this.rampUniforms[i].value.setRGB(...s.color);
      }
    });
  }

  start() {
    const loop = async () => {
      if (this.disposed) return;
      try {
        const dt = this.clock.getDelta();
        if (!this.paused) {
          this.timeUniform.value += dt;
          this.frameUniform.value = (this.frameUniform.value + 1) >>> 0;
          await this.renderer.computeAsync(this.computeNode);
        }
        if (this.disposed) return;
        await this.renderer.renderAsync(this.scene, this.camera);
      } catch (err) {
        if (!this.disposed) {
          console.error('WebGPU particle render loop failed:', err);
        }
        return;
      }
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  resize(width: number, height: number) {
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.renderer.dispose();
  }
}

export async function isWebGPUSupported(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } };
  if (!nav.gpu) return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}
