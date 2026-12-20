export type RGB = [number, number, number];

export interface RampStop {
  t: number;
  color: RGB;
}

export interface NamedRamp {
  id: string;
  name: string;
  stops: RampStop[];
}

export const RAMP_PRESETS: NamedRamp[] = [
  {
    id: 'ember',
    name: 'Ember',
    stops: [
      { t: 0, color: [1.0, 0.9, 0.4] },
      { t: 0.5, color: [1.0, 0.4, 0.1] },
      { t: 1, color: [0.4, 0.05, 0.0] },
    ],
  },
  {
    id: 'ocean',
    name: 'Ocean',
    stops: [
      { t: 0, color: [0.4, 0.9, 1.0] },
      { t: 0.5, color: [0.1, 0.4, 0.9] },
      { t: 1, color: [0.02, 0.05, 0.2] },
    ],
  },
  {
    id: 'aurora',
    name: 'Aurora',
    stops: [
      { t: 0, color: [0.4, 1.0, 0.6] },
      { t: 0.5, color: [0.6, 0.4, 1.0] },
      { t: 1, color: [1.0, 0.4, 0.8] },
    ],
  },
  {
    id: 'mono',
    name: 'Mono',
    stops: [
      { t: 0, color: [1, 1, 1] },
      { t: 1, color: [0.2, 0.2, 0.2] },
    ],
  },
];

export function normalizeStops(stops: RampStop[]): RampStop[] {
  if (stops.length === 0) throw new Error('ramp needs at least one stop');
  const sorted = [...stops].sort((a, b) => a.t - b.t);
  for (const s of sorted) {
    if (s.t < 0 || s.t > 1) throw new Error(`stop t=${s.t} out of range [0,1]`);
    for (const c of s.color) {
      if (c < 0 || c > 1) throw new Error(`color component ${c} out of range [0,1]`);
    }
  }
  return sorted;
}

export function sampleRamp(stops: RampStop[], t: number): RGB {
  const s = normalizeStops(stops);
  const clamped = Math.max(0, Math.min(1, t));

  if (clamped <= s[0].t) return [...s[0].color] as RGB;
  if (clamped >= s[s.length - 1].t) return [...s[s.length - 1].color] as RGB;

  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i];
    const b = s[i + 1];
    if (clamped >= a.t && clamped <= b.t) {
      const span = b.t - a.t;
      const f = span < 1e-9 ? 0 : (clamped - a.t) / span;
      return [
        a.color[0] + (b.color[0] - a.color[0]) * f,
        a.color[1] + (b.color[1] - a.color[1]) * f,
        a.color[2] + (b.color[2] - a.color[2]) * f,
      ];
    }
  }
  return [...s[s.length - 1].color] as RGB;
}

export function rampToCss(stops: RampStop[]): string {
  const s = normalizeStops(stops);
  const parts = s.map((stop) => {
    const [r, g, b] = stop.color;
    const hex = (c: number) => Math.round(c * 255).toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)} ${Math.round(stop.t * 100)}%`;
  });
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}
