// Shared constants for every module.
export const H = 1 / 60;
export const GRAVITY = -13.5;

export const TEAM_COLOR = { blue: 0x1f6bff, red: 0xe5262b, grey: 0x8b9096 };

// Rapier collision groups: membership in the high 16 bits, filter in the low 16.
const G = { WORLD: 1, CAR: 2, PROP: 4, DEBRIS: 8, GHOST: 16 };
const group = (member, filter) => ((member << 16) | filter) >>> 0;
export const GROUPS = {
  world: group(G.WORLD, 0xffff),
  car: group(G.CAR, G.WORLD | G.CAR | G.PROP),
  prop: group(G.PROP, G.WORLD | G.CAR | G.PROP),
  debris: group(G.DEBRIS, G.WORLD),
  ghost: group(G.GHOST, G.WORLD),
  // for ray casts
  rayWorld: group(0xffff, G.WORLD),            // static world only (camera, line of sight)
  rayWheel: group(0xffff, G.WORLD | G.PROP),   // suspension rays; exclude own body too
};

export const DEFAULT_SETTINGS = {
  hideTime: 25, seekTime: 240, seekers: 0, mode: 'infection', bots: 0, rounds: 3, pulse: true,
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

export function rng(seed) { // mulberry32
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cars and the characters who drive them (indices travel over the network: only ever append).
export const CAR_COUNT = 12;
export const DRIVERS = [
  { name: 'Bolt', blurb: 'A worried toaster' },
  { name: 'Dolores', blurb: 'A pigeon with her curlers in' },
  { name: 'Sir Crumb', blurb: 'A croissant of noble birth' },
  { name: 'Moss', blurb: 'A sleepy blob from the swamp' },
  { name: 'Biscuit', blurb: 'A raccoon on roadworks duty' },
  { name: 'Captain Kelp', blurb: 'A lobster far from the sea' },
  { name: 'Nana Turbo', blurb: 'All perm, no brakes' },
  { name: 'Gherkin', blurb: 'A gherkin who has seen things' },
  { name: 'Argyle', blurb: 'A sock with a lot to say' },
  { name: 'Barbara', blurb: 'An aerobics cactus with a balloon' },
  { name: 'Admiral Wobble', blurb: 'A jellyfish who brought his own sea' },
  { name: 'Morag', blurb: 'A highland cow on her eleventh test' },
  { name: 'Little Harold', blurb: 'Eighty-four, still the baby' },
  { name: 'Maestro Wheeze', blurb: 'An accordion with stage fright' },
  { name: 'Mrs Rumbles', blurb: 'A small volcano, mostly calm' },
  { name: 'Priscilla', blurb: 'An ostrich who copes by hiding' },
];
