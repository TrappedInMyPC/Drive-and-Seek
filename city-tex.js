// Procedural texture arrays for the whole city: one draw-call friendly material samples these by layer.
// Array A: sRGB albedo + alpha mask (0 = wall that takes the tint, .5 = untinted trim, 1 = glass).
// Array B (med/high): normal.xy, roughness, cavity.
import * as THREE from 'three';
import { rng } from './config.js?v=mybkgbni';

// name: [tile size in metres (w,h), base roughness, noise amount]
const DEF = {
  asphalt: [6, 6, .78, .34], pavers: [2.4, 2.4, .74, .2], concrete: [5, 5, .82, .13], brick: [2.4, 2.4, .86, .22],
  cobble: [1.8, 1.8, .66, .2], grass: [5, 5, .95, .4], dirt: [6, 6, .95, .42], corr: [2, 2, .5, .12],
  plaster: [6, 6, .88, .16], gravel: [4, 4, .95, .3], wood: [2, 2, .75, .25], metal: [3, 3, .45, .1],
  glassA: [3, 3.5, .5, .08], winBrick: [3, 3.4, .86, .16], winStone: [3, 3.6, .8, .14], winRibbon: [3.4, 3.5, .8, .14],
  winStucco: [3, 3.3, .88, .14], shopA: [4, 4.2, .6, .1], shopB: [4, 4.2, .6, .1], shutter: [3.6, 4, .5, .1],
  wallBlank: [4, 4, .86, .2], hoard: [2.4, 2.4, .7, .16], container: [6, 2.6, .5, .12], tile: [2, 2, .3, .08],
  lamp: [1, 1, .5, 0], paint: [1, 1, .6, .1], signs: [1, 1, .5, .05], factory: [4, 5, .84, .18], rust: [3, 3, .8, .5], slate: [2.4, 2.4, .6, .2],
  floor: [6, 6, .74, .17], plain: [3, 3, .82, .22], bits: [1, 1, .7, .08],
};
export const LAYERS = Object.keys(DEF);
export const L = Object.fromEntries(LAYERS.map((n, i) => [n, i]));
export const TILE = LAYERS.map(n => [DEF[n][0], DEF[n][1]]);
export const ROUGH = LAYERS.map(n => DEF[n][2]);
export const SIGN_WORDS = ['BAKERY', 'HARDWARE', 'CAFE LUNA', 'TAILOR', 'BOOKS', 'NOODLES', 'PHARMACY', 'RECORDS',
  'GROCER', 'BARBER', 'OPTICIAN', 'FLORIST', 'LAUNDRY', 'CYCLES', 'DELI', 'PRINTWORKS'];

const g = v => `rgb(${v | 0},${v | 0},${v | 0})`;

function painter(S) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d', { willReadFrequently: true }); };
  const A = mk(), D = mk();
  return {
    S, A, D,
    // normalised rect; y measured from the TOP of the tile. h height, r rough, m mask (0..255)
    r(x, y, w, h, col, ht = 128, ro = 200, m = 0) {
      A.fillStyle = col; A.fillRect(x * S, y * S, w * S, h * S);
      D.fillStyle = `rgb(${ht | 0},${ro | 0},${m | 0})`; D.fillRect(x * S, y * S, w * S, h * S);
    },
    // albedo-only shade
    s(x, y, w, h, col) { A.fillStyle = col; A.fillRect(x * S, y * S, w * S, h * S); },
    grad(x, y, w, h, c0, c1, horiz) {
      const q = A.createLinearGradient(x * S, y * S, (horiz ? x + w : x) * S, (horiz ? y : y + h) * S);
      q.addColorStop(0, c0); q.addColorStop(1, c1); A.fillStyle = q; A.fillRect(x * S, y * S, w * S, h * S);
    },
    c(x, y, rad, col, ht, ro = 200, m = 0) {
      A.fillStyle = col; A.beginPath(); A.arc(x * S, y * S, rad * S, 0, 7); A.fill();
      if (ht !== undefined) { D.fillStyle = `rgb(${ht | 0},${ro | 0},${m | 0})`; D.beginPath(); D.arc(x * S, y * S, rad * S, 0, 7); D.fill(); }
    },
  };
}

function bricks(p, R, nx, ny, mortar, base, vary, ro = 220) {
  p.r(0, 0, 1, 1, g(mortar), 70, 235);
  const w = 1 / nx, h = 1 / ny, m = .0022;
  for (let j = 0; j < ny; j++) for (let i = 0; i <= nx; i++) {
    const x = (i - (j % 2) * .5) * w, v = base + (R() - .5) * vary, k = R();
    const c = `rgb(${v | 0},${(v * (k > .85 ? .9 : .97)) | 0},${(v * (k > .85 ? .84 : .94)) | 0})`;
    p.r(x + m, j * h + m, w - 2 * m, h - 2 * m, c, 140 + R() * 26, ro);
    if (x + w > 1) p.r(x - 1 + m, j * h + m, w - 2 * m, h - 2 * m, c, 150, ro);
  }
}

function sash(p, x, y, w, h, frame, cols, rows, ft = .016) { // window with painted reveal, frame, glazing bars
  p.r(x - .012, y - .012, w + .024, h + .024, g(70), 60, 220, 128);           // reveal
  p.r(x, y, w, h, frame, 78, 130, 128);
  const cw = (w - ft) / cols, ch = (h - ft) / rows;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++)
    p.r(x + ft + i * cw, y + ft + j * ch, cw - ft, ch - ft, '#39434d', 48, 16, 255);
  p.grad(x, y, w, .035, 'rgba(0,0,0,.62)', 'rgba(0,0,0,0)');                 // soffit shadow
  p.grad(x, y, .02, h, 'rgba(0,0,0,.4)', 'rgba(0,0,0,0)', true);
}

const PAINT = {
  asphalt(p, R) {
    p.r(0, 0, 1, 1, '#5d5c5b', 128, 190);
    for (let i = 0; i < 5200; i++) { const v = 58 + R() * 92, x = R(), y = R(), s = .0015 + R() * .003; p.r(x, y, s, s, g(v), 108 + R() * 60, 150 + R() * 80); }
    p.A.lineCap = 'round';
    for (let k = 0; k < 3; k++) { // tar-sealed cracks
      let x = R(), y = R(), a = R() * 6; p.A.strokeStyle = 'rgba(32,31,32,.75)'; p.A.lineWidth = p.S * .005; p.A.beginPath(); p.A.moveTo(x * p.S, y * p.S);
      for (let i = 0; i < 9; i++) { a += (R() - .5) * 1.2; x += Math.cos(a) * .035; y += Math.sin(a) * .035; p.A.lineTo(x * p.S, y * p.S); } p.A.stroke();
    }
  },
  pavers(p, R) {
    p.r(0, 0, 1, 1, g(98), 70, 230);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const v = 164 + R() * 26; p.r(i / 4 + .004, j / 4 + .004, .242, .242, `rgb(${v},${v - 3 | 0},${v - 9 | 0})`, 140 + R() * 10, 175 + R() * 30);
    }
    for (let i = 0; i < 24; i++) p.c(R(), R(), .003 + R() * .005, 'rgba(50,48,46,.5)');
  },
  concrete(p, R) {
    p.r(0, 0, 1, 1, '#b1aea8', 130, 205);
    for (let i = 0; i < 700; i++) { const v = 140 + R() * 60; p.s(R(), R(), .004, .004, `rgba(${v},${v},${v},.5)`); }
    for (const q of [0, .5]) { p.r(0, q, 1, .005, g(118), 70, 230); p.r(q, 0, .005, 1, g(118), 70, 230); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) p.c(.125 + i * .25, .125 + j * .25, .0038, g(118), 90, 230);
  },
  brick(p, R) { bricks(p, R, 10, 32, 150, 196, 62); },
  cobble(p, R) {
    p.r(0, 0, 1, 1, g(62), 40, 230);
    for (let j = 0; j < 14; j++) for (let i = 0; i <= 10; i++) {
      const w = .1, h = 1 / 14, x = (i - (j % 2) * .5) * w, v = 118 + R() * 54;
      for (const X of x + w > 1 ? [x, x - 1] : [x]) {
        p.r(X + .006, j * h + .005, w - .012, h - .010, g(v * .86), 110, 150);
        p.r(X + .013, j * h + .011, w - .026, h - .022, `rgb(${v | 0},${v * .98 | 0},${v * .95 | 0})`, 168 + R() * 30, 130 + R() * 40);
      }
    }
  },
  grass(p, R) {
    p.r(0, 0, 1, 1, '#5d6a35', 110, 240);
    const cs = ['#4c5a2b', '#6c7a3c', '#7f8544', '#58662f', '#8c8a4c', '#434f27'];
    for (let i = 0; i < 6000; i++) p.r(R(), R(), .0025, .008 + R() * .012, cs[R() * 6 | 0], 90 + R() * 110, 240);
  },
  dirt(p, R) {
    p.r(0, 0, 1, 1, '#857663', 120, 240);
    for (let i = 0; i < 2600; i++) { const v = .6 + R() * .7; p.c(R(), R(), .0015 + R() * R() * .012, `rgba(${134 * v | 0},${117 * v | 0},${96 * v | 0},.7)`, 90 + R() * 110, 235); }
    for (let i = 0; i < 6; i++) { const y = R(); p.s(0, y, 1, .02, 'rgba(60,44,28,.22)'); }
  },
  corr(p) {
    const n = 12; for (let i = 0; i < n; i++) for (let k = 0; k < 8; k++) {
      const t = k / 8, h = .5 + .5 * Math.sin(t * 6.283), v = 178 + h * 34 - (t > .5 ? 14 : 0); p.r((i + t) / n, 0, 1 / n / 8 + .002, 1, g(v), 60 + h * 140, 120);
    }
    p.s(0, .985, 1, .015, 'rgba(0,0,0,.35)'); for (let i = 0; i < 12; i++) p.c((i + .25) / 12, .97, .005, g(120), 220, 100);
  },
  plaster(p, R) {
    p.r(0, 0, 1, 1, '#cfcac0', 128, 220);
    for (let i = 0; i < 2600; i++) p.r(R(), R(), .004 + R() * .01, .003, `rgba(${200 + R() * 40 | 0},${196 + R() * 40 | 0},${186 + R() * 40 | 0},.35)`, 118 + R() * 22, 220);
    for (let i = 0; i < 8; i++) { const x = R(), w = .01 + R() * .03; p.grad(x, 0, w, .3 + R() * .6, 'rgba(70,64,56,.22)', 'rgba(70,64,56,0)'); }
  },
  gravel(p, R) {
    p.r(0, 0, 1, 1, '#76746f', 110, 240);
    for (let i = 0; i < 5000; i++) p.c(R(), R(), .002 + R() * .003, g(80 + R() * 110), 90 + R() * 120, 235);
    p.r(0, 0, 1, .008, '#4c4a48', 160, 140); p.r(0, .5, 1, .006, '#4c4a48', 160, 140);
  },
  wood(p, R) {
    for (let i = 0; i < 8; i++) {
      const v = 150 + R() * 50; p.r(i / 8, 0, 1 / 8, 1, `rgb(${v},${v * .93 | 0},${v * .82 | 0})`, 140, 190);
      for (let k = 0; k < 12; k++) p.s(i / 8 + R() * .115, 0, .003, 1, `rgba(70,46,26,${.1 + R() * .2})`);
      p.r(i / 8, 0, .008, 1, g(48), 40, 230); p.c(i / 8 + .06, .06, .006, g(60)); p.c(i / 8 + .06, .56, .006, g(60));
    }
  },
  metal(p, R) {
    p.r(0, 0, 1, 1, '#c3c3c1', 128, 110);
    for (let i = 0; i < 260; i++) p.s(R(), R(), .02 + R() * .1, .002, `rgba(${R() > .5 ? 255 : 90},${R() > .5 ? 250 : 90},${R() > .5 ? 245 : 90},.12)`);
    p.r(0, 0, 1, .006, g(110), 60, 150); p.r(0, 0, .006, 1, g(110), 60, 150);
  },
  glassA(p) { // curtain-wall bay
    p.r(0, 0, 1, 1, '#5a6066', 120, 90, 128);
    p.r(.02, .02, .47, .70, '#3e4a54', 90, 12, 255); p.r(.51, .02, .47, .70, '#3e4a54', 90, 12, 255);
    p.r(.02, .74, .96, .24, '#59646c', 96, 40, 175);                          // spandrel glass
    p.s(0, .72, 1, .012, 'rgba(230,235,240,.35)'); p.s(.49, 0, .008, .73, 'rgba(230,235,240,.35)'); p.s(0, 0, .01, 1, 'rgba(230,235,240,.35)');
  },
  winBrick(p, R) {
    bricks(p, R, 13, 45, 150, 196, 58);
    for (let i = 0; i < 7; i++) p.r(.27 + i * .067, .125, .061, .075, `rgb(${206 + R() * 16 | 0},${196 + R() * 16 | 0},${184 | 0})`, 176, 215, 70); // soldier-course lintel
    sash(p, .28, .2, .44, .54, '#d6d1c6', 2, 2);
    p.r(.25, .74, .5, .036, '#c9c3b7', 215, 200, 128); p.grad(.25, .776, .5, .05, 'rgba(0,0,0,.4)', 'rgba(0,0,0,0)');
    p.grad(.27, .8, .03, .2, 'rgba(40,32,26,.3)', 'rgba(40,32,26,0)'); p.grad(.70, .8, .03, .18, 'rgba(40,32,26,.3)', 'rgba(40,32,26,0)');
  },
  winStone(p, R) {
    p.r(0, 0, 1, 1, g(140), 70, 225);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 3; i++) { const v = 196 + R() * 24; p.r((i - (j % 2) * .5) / 2 + .004, j / 8 + .004, .492, .117, `rgb(${v | 0},${v * .97 | 0},${v * .9 | 0})`, 138 + R() * 8, 205); }
    p.r(.2, .06, .6, .74, '#dcd5c6', 178, 200, 60); p.r(.16, .03, .68, .045, '#e2dbcc', 226, 200, 60); p.grad(.16, .075, .68, .03, 'rgba(0,0,0,.4)', 'rgba(0,0,0,0)');
    sash(p, .27, .13, .46, .62, '#4a453e', 2, 3, .014);
    p.r(.2, .77, .6, .04, '#e0d9ca', 225, 200, 60); p.grad(.2, .81, .6, .05, 'rgba(0,0,0,.4)', 'rgba(0,0,0,0)');
  },
  winRibbon(p, R) {
    p.r(0, 0, 1, 1, '#c4c1ba', 140, 210);
    for (let i = 0; i < 300; i++) p.s(R(), R(), .006, .006, 'rgba(120,116,110,.25)');
    p.r(0, .14, 1, .52, g(52), 60, 200, 128);
    for (let i = 0; i < 2; i++) { p.r(i * .5 + .012, .16, .476, .48, '#5c6064', 74, 110, 128); p.r(i * .5 + .024, .172, .452, .455, '#3a444d', 52, 14, 255); }
    p.grad(0, .14, 1, .05, 'rgba(0,0,0,.6)', 'rgba(0,0,0,0)');
    p.r(0, .655, 1, .03, '#d3cfc7', 220, 200); p.r(0, .985, 1, .015, g(120), 70, 220); p.r(0, 0, .006, .14, g(120), 70); p.r(0, .69, .006, .31, g(120), 70);
    for (let i = 0; i < 7; i++) p.grad(R(), .69, .012 + R() * .02, .28, 'rgba(60,54,48,.24)', 'rgba(60,54,48,0)');
  },
  winStucco(p, R) {
    p.r(0, 0, 1, 1, '#d2ccc0', 128, 220);
    for (let i = 0; i < 900; i++) p.s(R(), R(), .012, .004, `rgba(255,250,240,${R() * .16})`);
    p.r(.3, .14, .4, .6, '#e4decf', 172, 200, 90); sash(p, .335, .17, .33, .54, '#e0dacc', 2, 3, .014);
    for (const x of [.15, .69]) { p.r(x, .16, .16, .56, '#5c6a62', 182, 170, 128); for (let k = 0; k < 15; k++) p.r(x + .018, .18 + k * .035, .124, .016, '#48544d', 130, 170, 128); }
    p.r(.28, .73, .44, .03, '#d9d2c2', 220, 200, 90); p.grad(.28, .76, .44, .05, 'rgba(0,0,0,.35)', 'rgba(0,0,0,0)');
    for (let i = 0; i < 4; i++) p.grad(R(), 0, .02 + R() * .04, .5 + R() * .5, 'rgba(80,68,52,.14)', 'rgba(80,68,52,0)');
  },
  shopA(p) { // wide display window + recessed door
    p.r(0, 0, 1, 1, '#cdc8be', 170, 120);
    p.r(0, .02, 1, .18, '#dedad0', 190, 110); p.r(0, .2, 1, .018, g(90), 80, 130); p.r(0, 0, 1, .02, '#eae5da', 230, 160);
    p.r(.04, .225, .6, .6, '#8f8c86', 100, 90); p.r(.055, .24, .57, .57, '#333c44', 56, 12, 255); p.r(.34, .24, .012, .57, '#8f8c86', 100, 90);
    p.r(.055, .335, .57, .01, '#8f8c86', 100, 90);
    p.r(.04, .83, .6, .15, '#b9b4aa', 150, 130); p.r(.07, .855, .25, .1, '#a8a399', 120, 130); p.r(.36, .855, .25, .1, '#a8a399', 120, 130);
    p.r(.69, .225, .27, .755, g(46), 50, 190, 128); p.r(.71, .33, .23, .65, '#97938b', 80, 100); p.r(.74, .36, .17, .44, '#333c44', 60, 12, 255); p.r(.71, .24, .23, .08, '#333c44', 60, 12, 255);
    p.s(.725, .6, .008, .12, '#e9d9a0'); p.grad(0, .218, 1, .03, 'rgba(0,0,0,.5)', 'rgba(0,0,0,0)'); p.r(0, .98, 1, .02, g(100), 160, 200);
  },
  shopB(p, R) { // stone piers, arched-head window, transom
    p.r(0, 0, 1, 1, '#cfc9bb', 180, 200);
    for (let j = 0; j < 9; j++) p.r(0, j / 9, 1, .008, g(128), 90, 220);
    p.r(.1, .16, .8, .84, g(60), 60, 190, 128);
    for (let i = 0; i < 4; i++) { p.r(.115 + i * .194, .18, .188, .16, '#6a665f', 92, 110, 128); p.r(.125 + i * .194, .19, .168, .14, '#36404a', 60, 12, 255); }
    for (let i = 0; i < 2; i++) { p.r(.115 + i * .388, .36, .376, .5, '#6a665f', 92, 110, 128); p.r(.13 + i * .388, .375, .346, .47, '#36404a', 60, 12, 255); }
    p.r(.115, .87, .77, .11, '#8d8678', 120, 160); p.grad(.1, .16, .8, .05, 'rgba(0,0,0,.55)', 'rgba(0,0,0,0)');
    p.r(0, .0, 1, .06, '#dcd6c8', 225, 200); p.grad(0, .06, 1, .03, 'rgba(0,0,0,.35)', 'rgba(0,0,0,0)');
  },
  shutter(p) {
    p.r(0, 0, 1, 1, '#b8b5ae', 170, 190);
    p.r(.06, .1, .88, .9, g(60), 60, 170, 128); p.r(.06, .1, .88, .07, '#a4a29c', 190, 120, 128);
    for (let i = 0; i < 26; i++) { const y = .17 + i * .0315; p.r(.075, y, .85, .02, '#a9a7a1', 150, 105, 128); p.r(.075, y + .02, .85, .0115, '#73716d', 90, 130, 128); }
    p.r(.44, .93, .12, .02, '#55534f', 190, 90, 128); p.grad(.06, .1, .88, .06, 'rgba(0,0,0,.4)', 'rgba(0,0,0,0)');
  },
  wallBlank(p, R) {
    bricks(p, R, 17, 53, 148, 188, 54);
    for (let i = 0; i < 3; i++) { const x = R() * .8; p.grad(x, 0, .05 + R() * .1, 1, 'rgba(40,34,30,.28)', 'rgba(40,34,30,0)'); }
    p.r(.62, .3, .16, .12, '#7c7a75', 190, 140, 128); for (let k = 0; k < 6; k++) p.r(.63, .312 + k * .017, .14, .008, '#44423f', 120, 150, 128); // vent
  },
  hoard(p, R) {
    for (let i = 0; i < 2; i++) { const v = 196 + R() * 12; p.r(i / 2, 0, .5, 1, g(v), 140, 170); p.r(i / 2, 0, .006, 1, g(80), 60, 200); }
    p.r(0, .0, 1, .05, g(150), 200, 170); p.r(0, .95, 1, .05, g(120), 200, 170);
    p.A.save(); p.A.beginPath(); p.A.rect(0, .74 * p.S, p.S, .14 * p.S); p.A.clip(); // hazard stripe
    for (let i = -1; i < 9; i++) { p.A.fillStyle = i % 2 ? '#2f2e2c' : '#e3b63a'; p.A.beginPath(); const s = p.S, x = i * s / 8; p.A.moveTo(x, .88 * s); p.A.lineTo(x + s / 8, .88 * s); p.A.lineTo(x + s / 4, .74 * s); p.A.lineTo(x + s / 8, .74 * s); p.A.fill(); } p.A.restore();
    p.D.fillStyle = 'rgb(140,150,128)'; p.D.fillRect(0, .74 * p.S, p.S, .14 * p.S);
  },
  container(p, R) {
    p.r(0, 0, 1, 1, g(188), 128, 130); const n = 22;
    for (let i = 0; i < n; i++) { p.r((i + .1) / n, .06, .5 / n, .88, g(204), 200, 125); p.r((i + .6) / n, .06, .08 / n, .88, g(140), 150, 140); p.r((i + .02) / n, .06, .08 / n, .88, g(224), 150, 120); }
    p.r(0, 0, 1, .06, g(172), 220, 130); p.r(0, .94, 1, .06, g(156), 220, 140); p.r(0, 0, .015, 1, g(176), 220, 130); p.r(.985, 0, .015, 1, g(160), 220, 130);
    for (let i = 0; i < 30; i++) p.grad(R(), .06 + R() * .5, .004 + R() * .01, .1 + R() * .3, 'rgba(96,58,36,.5)', 'rgba(96,58,36,0)');
    p.s(.66, .16, .26, .05, 'rgba(255,255,255,.55)'); p.s(.72, .25, .2, .03, 'rgba(255,255,255,.45)');
  },
  tile(p, R) {
    p.r(0, 0, 1, 1, g(120), 60, 200);
    for (let j = 0; j < 10; j++) for (let i = 0; i <= 5; i++) { const x = (i - (j % 2) * .5) / 5, v = 206 + R() * 20; p.r(x + .003, j / 10 + .003, .194, .094, `rgb(${v | 0},${v | 0},${v * .96 | 0})`, 160 + R() * 10, 60 + R() * 20); if (x + .2 > 1) p.r(x - .997, j / 10 + .003, .194, .094, g(v), 165, 66); }
  },
  lamp(p) { p.r(0, 0, 1, 1, '#ffffff', 128, 120); },
  paint(p) { p.r(0, 0, 1, 1, '#e8e6e0', 128, 150); },
  signs(p, R) { // 2 x 8 grid of shop names
    p.r(0, 0, 1, 1, '#d8d3c6', 150, 110);
    const cs = ['#2f3b37', '#4a3a2c', '#38404a', '#56503c', '#3b3532', '#5a4a3a', '#2e3a44', '#473f39'];
    for (let i = 0; i < 16; i++) {
      const x = (i % 2) / 2, y = (i / 2 | 0) / 8; p.r(x, y, .5, .125, cs[(i * 5 + 2) % 8], 140, 100, 128); p.r(x + .008, y + .008, .484, .109, cs[(i * 5 + 2) % 8], 150, 100, 128);
      p.A.strokeStyle = 'rgba(232,214,170,.7)'; p.A.lineWidth = p.S * .003; p.A.strokeRect((x + .012) * p.S, (y + .014) * p.S, .476 * p.S, .097 * p.S);
      p.A.fillStyle = '#efe4c8'; p.A.font = `600 ${p.S * .062}px Georgia, 'Times New Roman', serif`; p.A.textAlign = 'center'; p.A.textBaseline = 'middle';
      p.A.fillText(SIGN_WORDS[i], (x + .25) * p.S, (y + .066) * p.S, .42 * p.S);
    }
  },
  factory(p, R) {
    bricks(p, R, 17, 66, 144, 190, 56);
    p.r(.14, .1, .72, .035, '#c7bfb0', 200, 200, 110); sash(p, .16, .135, .68, .6, '#58605c', 5, 6, .008); p.r(.13, .735, .74, .03, '#c7bfb0', 216, 200, 110); p.grad(.13, .765, .74, .05, 'rgba(0,0,0,.4)', 'rgba(0,0,0,0)');
    p.r(0, 0, .05, 1, g(176), 210, 215); p.r(.95, 0, .05, 1, g(176), 210, 215);
  },
  rust(p, R) {
    p.r(0, 0, 1, 1, '#8a7466', 128, 200);
    for (let i = 0; i < 900; i++) { const v = R(); p.c(R(), R(), R() * R() * .05, `rgba(${110 + v * 70 | 0},${70 + v * 50 | 0},${46 + v * 40 | 0},.3)`); }
  },
  floor(p, R) {
    p.r(0, 0, 1, 1, '#a9a59e', 130, 190);
    for (let i = 0; i < 2200; i++) { const v = 120 + R() * 80; p.s(R(), R(), .003, .003, `rgba(${v},${v},${v},.45)`); }
    p.r(0, 0, 1, .004, g(104), 60, 230); p.r(0, 0, .004, 1, g(104), 60, 230);
    for (let i = 0; i < 9; i++) p.c(R(), R(), .01 + R() * .035, 'rgba(48,42,38,.10)');
    for (let i = 0; i < 5; i++) { const x = R(); p.s(x, 0, .02, 1, 'rgba(40,36,34,.10)'); p.s((x + .27) % 1, 0, .02, 1, 'rgba(40,36,34,.10)'); }
  },
  plain(p, R) { p.r(0, 0, 1, 1, '#c2beb5', 128, 210); for (let i = 0; i < 1500; i++) { const v = 150 + R() * 80; p.s(R(), R(), .005, .005, `rgba(${v},${v - 3 | 0},${v - 10 | 0},.35)`); } },
  bits(p) { // 2x2: panelled door, barred window / roller shutter, louvre and meter box
    p.r(0, 0, 1, 1, g(110), 100, 180);
    p.r(0, 0, .5, .5, '#8d877b', 170, 170, 128); p.r(.05, .05, .4, .45, '#c4beb0', 120, 120); for (const x of [.08, .26]) for (const [y, h] of [[.08, .13], [.24, .22]]) { p.r(x, y, .16, h, '#a39d90', 80, 130); p.r(x + .012, y + .012, .136, h - .024, '#b9b3a5', 130, 120); } p.c(.42, .29, .008, '#d8c890', 200, 60, 128); p.grad(.05, .05, .4, .04, 'rgba(0,0,0,.5)', 'rgba(0,0,0,0)');
    p.r(.5, 0, .5, .5, '#a8a294', 180, 190, 128); p.r(.54, .04, .42, .42, '#2f373d', 50, 20, 255); for (let i = 0; i < 6; i++) p.r(.57 + i * .068, .04, .013, .42, '#4a4844', 200, 120, 128); p.r(.54, .15, .42, .013, '#4a4844', 210, 120, 128); p.r(.54, .33, .42, .013, '#4a4844', 210, 120, 128); p.grad(.54, .04, .42, .05, 'rgba(0,0,0,.6)', 'rgba(0,0,0,0)');
    p.r(0, .5, .5, .5, '#7f7b73', 180, 150, 128); for (let i = 0; i < 15; i++) { const y = .56 + i * .029; p.r(.03, y, .44, .018, '#bab5aa', 150, 110); p.r(.03, y + .018, .44, .011, '#77736b', 90, 130); } p.grad(.03, .55, .44, .05, 'rgba(0,0,0,.45)', 'rgba(0,0,0,0)');
    p.r(.5, .5, .5, .5, '#8f8c85', 160, 140, 128); for (let i = 0; i < 9; i++) p.r(.54, .55 + i * .045, .42, .024, '#4e4c48', 80, 150, 128);
  },
  slate(p, R) {
    p.r(0, 0, 1, 1, g(70), 60, 170);
    for (let j = 0; j < 12; j++) for (let i = 0; i <= 8; i++) { const x = (i - (j % 2) * .5) / 8, v = 120 + R() * 44; for (const X of x + .125 > 1 ? [x, x - 1] : [x]) { p.r(X + .003, j / 12 + .002, .119, .079, `rgb(${v * .96 | 0},${v | 0},${v * 1.06 | 0})`, 120 + R() * 40, 130 + R() * 30); p.s(X, j / 12, .125, .006, 'rgba(0,0,0,.4)'); } }
  },
};

export function tileNoise(S, seed, octs = [[4, .5], [8, .28], [16, .16], [48, .1]]) {
  const out = new Float32Array(S * S), R = rng(seed); let tot = 0;
  for (const [P, amp] of octs) {
    tot += amp; const lat = new Float32Array(P * P); for (let i = 0; i < P * P; i++) lat[i] = R();
    const ix = new Int32Array(S), ix1 = new Int32Array(S), fx = new Float32Array(S);
    for (let i = 0; i < S; i++) { const f = i / S * P, k = f | 0, t = f - k; ix[i] = k; ix1[i] = (k + 1) % P; fx[i] = t * t * (3 - 2 * t); }
    for (let y = 0; y < S; y++) { const a = ix[y] * P, b = ix1[y] * P, v = fx[y]; for (let x = 0; x < S; x++) { const u = fx[x], i = ix[x], j = ix1[x]; const p = lat[a + i] + (lat[a + j] - lat[a + i]) * u, q = lat[b + i] + (lat[b + j] - lat[b + i]) * u; out[y * S + x] += (p + (q - p) * v) * amp; } }
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot; return out;
}

export async function makeTextures(quality, seed, aniso, onP = () => {}) {
  const S = quality === 'low' ? 256 : 512, N = LAYERS.length, SB = quality === 'high' ? 512 : 256, wantB = quality !== 'low';
  const a = new Uint8Array(S * S * 4 * N), b = wantB ? new Uint8Array(SB * SB * 4 * N) : null;
  const p = painter(S), R = rng(seed * 977 + 5), noise = tileNoise(S, seed + 11);
  let t0 = performance.now();
  for (let l = 0; l < N; l++) {
    const name = LAYERS[l], amp = DEF[name][3];
    PAINT[name](p, R);
    const src = p.A.getImageData(0, 0, S, S).data, dat = p.D.getImageData(0, 0, S, S).data;
    const o = l * S * S * 4, off = (l * 7919) % (S * S);
    for (let y = 0; y < S; y++) {
      const oy = o + (S - 1 - y) * S * 4;
      for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4, n = 1 + (noise[(y * S + x + off) % (S * S)] - .5) * amp * 1.6, m = dat[i + 2], k = m > 200 ? 1 : n, d = oy + x * 4;
        const r = src[i] * k, gg = src[i + 1] * k, bb = src[i + 2] * k;
        a[d] = r > 255 ? 255 : r; a[d + 1] = gg > 255 ? 255 : gg; a[d + 2] = bb > 255 ? 255 : bb; a[d + 3] = m;
      }
    }
    if (wantB) {
      const st = S / SB, ob = l * SB * SB * 4, w = S - 1, H = (x, y) => dat[((y & w) * S + (x & w)) * 4];
      for (let y = 0; y < SB; y++) for (let x = 0; x < SB; x++) {
        const X = x * st, Y = y * st, i = (Y * S + X) * 4, d = ob + ((SB - 1 - y) * SB + x) * 4;
        const dx = (H(X + st, Y) - H(X - st, Y)) * .9, dy = (H(X, Y + st) - H(X, Y - st)) * .9;
        b[d] = Math.max(0, Math.min(255, 128 - dx)); b[d + 1] = Math.max(0, Math.min(255, 128 + dy)); b[d + 2] = dat[i + 1]; b[d + 3] = dat[i];
      }
    }
    if (performance.now() - t0 > 30) { onP((l + 1) / N); await new Promise(r => setTimeout(r)); t0 = performance.now(); }
  }
  const mk = (data, s, srgb) => {
    const t = new THREE.DataArrayTexture(data, s, s, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
    return t;
  };
  const nS = 256, nd = tileNoise(nS, seed + 3), nu = new Uint8Array(nS * nS * 4), n2 = tileNoise(nS, seed + 4, [[16, .5], [32, .3], [64, .2]]);
  { // leaf cluster alpha
    const q = painter(nS).A, R2 = rng(seed + 9); q.fillStyle = '#000'; q.fillRect(0, 0, nS, nS); q.fillStyle = '#fff';
    for (let i = 0; i < 330; i++) { const a = R2() * 6.283, r = Math.pow(R2(), .6) * 112, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r; q.save(); q.translate(x, y); q.rotate(R2() * 6.283); q.beginPath(); q.ellipse(0, 0, 9, 4.4, 0, 0, 7); q.fill(); q.restore(); }
    const im = q.getImageData(0, 0, nS, nS).data; for (let i = 0; i < nS * nS; i++) nu[i * 4 + 2] = im[i * 4];
  }
  for (let i = 0; i < nS * nS; i++) { nu[i * 4] = nd[i] * 255; nu[i * 4 + 1] = n2[i] * 255; nu[i * 4 + 3] = 255; }
  const nT = new THREE.DataTexture(nu, nS, nS); nT.wrapS = nT.wrapT = THREE.RepeatWrapping; nT.minFilter = THREE.LinearMipmapLinearFilter; nT.magFilter = THREE.LinearFilter; nT.generateMipmaps = true; nT.needsUpdate = true;
  return { A: mk(a, S, true), B: b && mk(b, SB, false), N: nT };
}
