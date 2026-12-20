'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MODE_ORDER, PRESETS, type PhysicsMode } from '@/sim/playground/presets';
import { RAMP_PRESETS, rampToCss, type RampStop } from '@/sim/playground/ramp';
import { PlaygroundRenderer, isWebGPUSupported, type PlaygroundSettings } from '@/sim/playground/renderer';

const DEFAULT_RAMP: RampStop[] = RAMP_PRESETS[0].stops;

export default function Playground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<PlaygroundRenderer | null>(null);

  const [mode, setMode] = useState<PhysicsMode>('gravity');
  const [count, setCount] = useState(2000);
  const [lifetime, setLifetime] = useState(4.0);
  const [rampId, setRampId] = useState(RAMP_PRESETS[0].id);
  const [paused, setPaused] = useState(false);
  const [webgpuOk, setWebgpuOk] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ramp = RAMP_PRESETS.find((r) => r.id === rampId)?.stops ?? DEFAULT_RAMP;

  const settings: PlaygroundSettings = { mode, count, lifetime, ramp, paused };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    let cancelled = false;
    isWebGPUSupported().then((ok) => {
      if (!cancelled) setWebgpuOk(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (webgpuOk !== true || !canvasRef.current) return;

    let renderer: PlaygroundRenderer;
    try {
      renderer = new PlaygroundRenderer(canvasRef.current, settingsRef.current);
      rendererRef.current = renderer;
      renderer.start();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to initialize WebGPU renderer');
      return;
    }

    const onResize = () => {
      const canvas = canvasRef.current;
      if (canvas && rendererRef.current) {
        rendererRef.current.resize(canvas.clientWidth, canvas.clientHeight);
      }
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [webgpuOk]);

  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.setSettings(settingsRef.current);
    }
  }, [mode, count, lifetime, ramp, paused]);

  const onKey = useCallback((e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      setPaused((v) => !v);
    }
  }, []);

  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  if (webgpuOk === null) {
    return (
      <div className="app">
        <div className="playground-loading">Checking WebGPU support…</div>
      </div>
    );
  }

  if (webgpuOk === false) {
    return (
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="logo">◆</span>
            <div>
              <h1>
                PARTICLE<span>//</span>PLAYGROUND
              </h1>
              <p>Three.js WebGPU GPU compute particles</p>
            </div>
          </div>
          <div className="top-actions">
            <a className="btn" href="/particle-sandbox/">
              ← Sandbox
            </a>
          </div>
        </header>
        <div className="playground-unsupported">
          <h2>WebGPU required</h2>
          <p>
            This playground uses Three.js WebGPU with TSL compute shaders. Your browser does not
            support WebGPU. Try Chrome 113+, Edge 113+, or a recent Firefox Nightly.
          </p>
          <a className="btn" href="/particle-sandbox/">
            ← Back to Sandbox
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◆</span>
          <div>
            <h1>
              PARTICLE<span>//</span>PLAYGROUND
            </h1>
            <p>Three.js WebGPU GPU compute particles</p>
          </div>
        </div>
        <div className="credit">
          Made by <span>ARA</span>
        </div>
        <div className="top-actions">
          <a className="btn" href="/particle-sandbox/">
            ← Sandbox
          </a>
          <button className={`btn play ${paused ? 'is-paused' : ''}`} onClick={() => setPaused((v) => !v)}>
            {paused ? '▶ Play' : '❚❚ Pause'}
          </button>
        </div>
      </header>

      <div className="playground-main">
        <section className="playground-stage">
          <div className="playground-frame">
            <canvas ref={canvasRef} className="playground-canvas" />
            {paused && <div className="paused-badge">PAUSED</div>}
            {error && <div className="playground-error">{error}</div>}
          </div>
          <p className="hint">Space to pause · GPU compute via TSL · No WebGL fallback</p>
        </section>

        <aside className="playground-panel">
          <section className="group">
            <h2>Physics Mode</h2>
            <div className="mode-list">
              {MODE_ORDER.map((id) => (
                <button
                  key={id}
                  className={`mode-btn ${mode === id ? 'active' : ''}`}
                  onClick={() => setMode(id)}
                >
                  <b>{PRESETS[id].name}</b>
                  <span>{PRESETS[id].description}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="group">
            <h2>Particles</h2>
            <label className="slider">
              <span>
                Count <b>{count.toLocaleString()}</b>
              </span>
              <input
                type="range"
                min={100}
                max={10000}
                step={100}
                value={count}
                onChange={(e) => setCount(+e.target.value)}
              />
            </label>
            <label className="slider">
              <span>
                Lifetime <b>{lifetime.toFixed(1)}s</b>
              </span>
              <input
                type="range"
                min={0.5}
                max={10}
                step={0.1}
                value={lifetime}
                onChange={(e) => setLifetime(+e.target.value)}
              />
            </label>
          </section>

          <section className="group">
            <h2>Color Ramp</h2>
            <div className="ramp-list">
              {RAMP_PRESETS.map((r) => (
                <button
                  key={r.id}
                  className={`ramp-btn ${rampId === r.id ? 'active' : ''}`}
                  onClick={() => setRampId(r.id)}
                >
                  <span className="ramp-preview" style={{ background: rampToCss(r.stops) }} />
                  {r.name}
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
