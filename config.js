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
export const CAR_COUNT = 12, CAR_MAX = 16;   // 12 and up are the joke cars (jokes.js); bots only drive real ones
export const DRIVERS = [
  { name: 'Stag Do Steve', blurb: 'Toaster. Still on the lash from Thursday', clean: { name: 'Toasty Steve', blurb: 'Toaster. Somebody pinned a note on his back' } },
  { name: 'Dirty Dolly', blurb: 'Forty a day, and she will crap on your bonnet', clean: { name: 'Dolly Coo', blurb: 'Up at dawn, curlers in, opinions ready' } },
  { name: 'Sir Crumbum', blurb: 'Knighted in a pub car park, barred from the pub', clean: { name: 'Sir Crumble', blurb: 'A croissant knight in a colander' } },
  { name: 'Swampgas Moss', blurb: 'It was not the dog. It was never the dog', clean: { name: 'Swampy Moss', blurb: 'The flies are friends of his' } },
  { name: 'Bin Juice Barry', blurb: 'Sacked by the bin men for drinking the bins', clean: { name: 'Bin Lid Barry', blurb: 'Knows every bin in town by name' } },
  { name: 'Captain Scurvy', blurb: 'Lobster. Barred from every port. Do not ask about the itch', clean: { name: 'Captain Scurvy', blurb: 'A lobster barred from every port' } },
  { name: 'Nana Nitrous', blurb: 'Smokes cigars, farts in lifts, brakes for nobody', clean: { name: 'Nana Nitrous', blurb: 'All perm, no brakes' } },
  { name: 'Pickled Pete', blurb: 'Pissed since the jar. Those are his own pants', clean: { name: 'Pickled Pete', blurb: 'A gherkin with an unusual crash helmet' } },
  { name: 'Toe Rag', blurb: 'One sock, one toe, no bloody manners', clean: { name: 'Old Sock', blurb: 'One sock, one toe, no manners' } },
  { name: 'Prickly Kev', blurb: 'You are thinking it. Everyone calls him it', clean: { name: 'Prickly Kev', blurb: 'Not a hugger' } },
  { name: 'Admiral Blotto', blurb: 'Breathes lager. Doctors say he must not stop', clean: { name: 'Admiral Bubbles', blurb: 'Brought his own sea along' } },
  { name: 'Methane Morag', blurb: 'Four per cent of all global warming, personally', clean: { name: 'Moody Morag', blurb: 'A highland cow who found a traffic cone' } },
  { name: 'Grotty Harold', blurb: 'Eighty-four, and that is his own hair. He has the receipt', clean: { name: 'Grumpy Harold', blurb: 'Eighty-four, and that is his own hair. He has the receipt' } },
  { name: 'Windbag Wayne', blurb: 'Lounge act. Most of it comes out the wrong end', clean: { name: 'Windbag Wayne', blurb: 'Lounge act. Every song has a big finish' } },
  { name: 'Mount Arsuvius', blurb: 'Had the chilli. Everybody should leave', clean: { name: 'Mount Grumble', blurb: 'Had the chilli. Stand well back' } },
  { name: 'Hungover Pris', blurb: 'Buries her head in the sand. It is the light, darling', clean: { name: 'Sleepy Pris', blurb: 'Buries her head in the sand. It is the light, darling' } },
  { name: 'Big Shit Sid', blurb: 'An actual turd. Somehow still pulls', clean: { name: 'Muddy Sid', blurb: 'Mostly mud. Hopefully' } },
  { name: 'Bastard Goose', blurb: 'Woke up and chose violence. Will fuck your day up', clean: { name: 'Grumpy Goose', blurb: 'Woke up on the wrong side of the pond' } },
  { name: 'Knobhead Keith', blurb: 'Traffic cone. Nicked himself from a roundabout, pissed', clean: { name: 'Conehead Keith', blurb: 'Traffic cone. Escaped from a roundabout' } },
];
