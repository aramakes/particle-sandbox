import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  instancedArray,
  instanceIndex,
  uniform,
  vec3,
  float,
  sin,
  length,
  mix,
  clamp,
} from 'three/tsl';
import { spawnAll, DEFAULT_EMITTER, type EmitterConfig } from './emitter';
import type { RampStop } from './ramp';
import { resolveParams, type PhysicsMode } from './presets';

export interface PlaygroundSettings {
  mode: PhysicsMode;
  count: number;
  lifetime: number;
  ramp: RampStop[];
  paused: boolean;
}

const MAX_PARTICLES = 10000;

type Node = any;
type UniformF = { value: number };
type UniformC = { value: THREE.Color };

export class PlaygroundRenderer {
  private renderer: THREE.WebGPURenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private points: THREE.Points | null = null;
  private positions: Node;
  private velocities: Node;
  private ages: Node;
  private lifetimes: Node;
  private modeUniform: UniformF;
  private timeUniform: UniformF;
  private paramsUniform: Record<string, UniformF>;
  private rampUniforms: UniformC[];
  private countUniform: UniformF;
  private lifetimeUniform: UniformF;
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

    const count = Math.min(settings.count, MAX_PARTICLES);
    this.countUniform = uniform(count) as unknown as UniformF;
    this.lifetimeUniform = uniform(settings.lifetime) as unknown as UniformF;
    this.timeUniform = uniform(0) as unknown as UniformF;
    this.modeUniform = uniform(0) as unknown as UniformF;

    const params = resolveParams(settings.mode);
    this.paramsUniform = {
      gravity: uniform(params.gravity) as unknown as UniformF,
      drag: uniform(params.drag) as unknown as UniformF,
      vortexStrength: uniform(params.vortexStrength) as unknown as UniformF,
      vortexRadius: uniform(params.vortexRadius) as unknown as UniformF,
      flockCohesion: uniform(params.flockCohesion) as unknown as UniformF,
      flockAlignment: uniform(params.flockAlignment) as unknown as UniformF,
      flockSeparation: uniform(params.flockSeparation) as unknown as UniformF,
      flockRadius: uniform(params.flockRadius) as unknown as UniformF,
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

    this.rampUniforms = settings.ramp.map((s) => uniform(new THREE.Color(...s.color)) as unknown as UniformC);

    this.setupCompute();
    this.setupRender();
  }

  private setupCompute() {
    const positions = this.positions;
    const velocities = this.velocities;
    const ages = this.ages;
    const lifetimes = this.lifetimes;
    const mode = this.modeUniform;
    const time = this.timeUniform;
    const P = this.paramsUniform;
    const count = this.countUniform;
    const lifetime = this.lifetimeUniform;
    const lifetimeVariance = uniform(DEFAULT_EMITTER.lifetimeVariance) as unknown as UniformF;

    const computeParticles = Fn(() => {
      const i: any = instanceIndex;

      If(i.lessThan(count as any), () => {
        const pos = positions.element(i);
        const vel = velocities.element(i);
        const age = ages.element(i);
        const life = lifetimes.element(i);

        const newAge = age.add(float(0.016));

        If(newAge.greaterThan(life), () => {
          const rng = sin((i as any).add(time as any).mul(12.9898)).mul(43758.5453).fract();
          const rng2 = sin((i as any).add(time as any).mul(78.233)).mul(43758.5453).fract();
          const rng3 = sin((i as any).add(time as any).mul(37.719)).mul(43758.5453).fract();
          const newPos = vec3(rng.sub(0.5), rng2.sub(0.5), rng3.sub(0.5));
          const newVel = vec3(rng2.sub(0.5), rng3.sub(0.5), rng.sub(0.5)).mul(2.0);
          positions.element(i).assign(newPos);
          velocities.element(i).assign(newVel);
          ages.element(i).assign(float(0));
          lifetimes.element(i).assign(
            (lifetime as any).add(rng.mul(2.0).sub(1.0).mul(lifetimeVariance as any)).max(0.1),
          );
        }).Else(() => {
          const acc = vec3(0.0, 0.0, 0.0);

          If((mode as any).equal(0), () => {
            acc.y.addAssign(P.gravity as any);
          }).ElseIf((mode as any).equal(1), () => {
            const r = length(vec3(pos.x, 0.0, pos.z));
            If(r.greaterThan(0.0001), () => {
              const tangent = vec3(pos.z.negate(), 0.0, pos.x).div(r);
              const falloff = clamp((P.vortexRadius as any).div(r.max(0.1)), 0.0, 1.0);
              acc.addAssign(tangent.mul(P.vortexStrength as any).mul(falloff));
              const inward = vec3(pos.x.negate(), 0.0, pos.z.negate()).normalize();
              acc.addAssign(inward.mul(P.vortexStrength as any).mul(falloff).mul(0.3));
            });
            acc.y.addAssign(sin((time as any).mul(2).add(pos.x)).mul(0.5));
          }).Else(() => {
            const cohesion = vec3(0.0, 0.0, 0.0);
            const alignment = vec3(0.0, 0.0, 0.0);
            const separation = vec3(0.0, 0.0, 0.0);
            const neighborCount = float(0);

            for (let k = 0; k < 8; k++) {
              const j: any = (instanceIndex as any).add(k + 1).mod(count as any);
              const otherPos = positions.element(j);
              const otherVel = velocities.element(j);
              const d = otherPos.sub(pos);
              const dist = length(d);
              If(dist.lessThan(P.flockRadius as any).and(dist.greaterThan(0.0001)), () => {
                neighborCount.addAssign(1);
                cohesion.addAssign(d);
                alignment.addAssign(otherVel);
                If(dist.lessThan((P.flockRadius as any).mul(0.4)), () => {
                  separation.subAssign(d.normalize());
                });
              });
            }

            If(neighborCount.greaterThan(0), () => {
              cohesion.divAssign(neighborCount);
              alignment.divAssign(neighborCount);
              acc.addAssign(cohesion.mul(P.flockCohesion as any));
              acc.addAssign(alignment.sub(vel).mul(P.flockAlignment as any));
              acc.addAssign(separation.mul(P.flockSeparation as any));
            });
          });

          const speed = length(vel);
          If(speed.greaterThan(0.0001).and((P.drag as any).greaterThan(0)), () => {
            acc.subAssign(vel.mul(P.drag as any));
          });

          const newVel = vel.add(acc.mul(0.016));
          const newPos = pos.add(newVel.mul(0.016));

          velocities.element(i).assign(newVel);
          positions.element(i).assign(newPos);
          ages.element(i).assign(newAge);
        });
      });
    });

    this.renderer.computeAsync(computeParticles() as any);
  }

  private setupRender() {
    const positions = this.positions;
    const ages = this.ages;
    const lifetimes = this.lifetimes;
    const rampUniforms = this.rampUniforms;

    const colorAt = (t: any) => {
      let color: any = rampUniforms[0];
      for (let i = 0; i < rampUniforms.length - 1; i++) {
        const a = rampUniforms[i];
        const b = rampUniforms[i + 1];
        const stopT = float(i / (rampUniforms.length - 1));
        const nextT = float((i + 1) / (rampUniforms.length - 1));
        const f = clamp(t.sub(stopT).div(nextT.sub(stopT)), 0.0, 1.0);
        color = mix(a as any, b as any, f);
      }
      return color;
    };

    const material = new THREE.PointsNodeMaterial();
    material.positionNode = positions.element(instanceIndex);
    const ageRatio = clamp(ages.element(instanceIndex).div(lifetimes.element(instanceIndex)), 0.0, 1.0);
    material.colorNode = colorAt(ageRatio);
    material.sizeNode = float(0.08);
    material.transparent = true;
    material.depthWrite = false;
    material.blending = THREE.AdditiveBlending;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3));

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  setSettings(settings: PlaygroundSettings) {
    const params = resolveParams(settings.mode);
    const modeIndex = settings.mode === 'gravity' ? 0 : settings.mode === 'vortex' ? 1 : 2;
    this.modeUniform.value = modeIndex;
    this.paramsUniform.gravity.value = params.gravity;
    this.paramsUniform.drag.value = params.drag;
    this.paramsUniform.vortexStrength.value = params.vortexStrength;
    this.paramsUniform.vortexRadius.value = params.vortexRadius;
    this.paramsUniform.flockCohesion.value = params.flockCohesion;
    this.paramsUniform.flockAlignment.value = params.flockAlignment;
    this.paramsUniform.flockSeparation.value = params.flockSeparation;
    this.paramsUniform.flockRadius.value = params.flockRadius;
    this.lifetimeUniform.value = settings.lifetime;
    this.countUniform.value = Math.min(settings.count, MAX_PARTICLES);

    settings.ramp.forEach((s, i) => {
      if (this.rampUniforms[i]) {
        this.rampUniforms[i].value.setRGB(...s.color);
      }
    });
  }

  start() {
    const loop = () => {
      if (this.disposed) return;
      const dt = this.clock.getDelta();
      this.timeUniform.value += dt;
      this.renderer.renderAsync(this.scene, this.camera);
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
