// Car body surfaces. Built in ground space (y = 0 is the road) and shifted by COM_H at the end. Nose at -Z.
import * as THREE from 'three';
import { STYLES, COM_H, PANELS } from './vehicle-styles.js?v=mybxdgom';
import { FACES } from './vehicle-faces.js?v=mybxdgom';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const D2R = Math.PI / 180;

/** Monotone cubic through [x, y] keys. */
export function curve(keys) {
  const n = keys.length, m = [];
  const d = (i) => (keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]);
  for (let i = 0; i < n; i++) { if (i === 0) m.push(d(0)); else if (i === n - 1) m.push(d(n - 2)); else { const a = d(i - 1), b = d(i); m.push(a * b <= 0 ? 0 : 2 * a * b / (a + b)); } }
  return (x) => {
    if (x <= keys[0][0]) return keys[0][1]; if (x >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (x > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], t = (x - keys[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * keys[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

// ---------------------------------------------------------------- shapes
// yT shoulder line, W half width, yB sill, crown bonnet crown, prof side section, nose/tail = fascia profile (height 0..1 -> setback)
const SHAPES = [
  { // Coupe: low nose, fastback, wide rear haunch
    yT: [[-2.18, 0.64], [-1.7, 0.735], [-1.32, 0.80], [-0.6, 0.845], [0.4, 0.885], [1.3, 0.955], [1.8, 0.955], [2.18, 0.93]],
    W: [[-2.18, 0.87], [-1.32, 0.92], [-0.35, 0.885], [0.45, 0.89], [1.24, 0.93], [2.18, 0.86]],
    yB: [[-2.18, 0.20], [-1.3, 0.19], [0, 0.17], [1.3, 0.19], [2.18, 0.27]], crown: [[-2.18, 0.035], [-1.3, 0.085], [-0.8, 0.075], [1.3, 0.035], [2.18, 0.02]],
    prof: [[0, 0.93], [0.16, 0.965], [0.45, 0.992], [0.66, 1.0], [0.72, 0.985], [1, 0.955]], hip: 0.03, rr: 0.10, bw: 0.67,
    nose: [[0, 0.09], [0.12, 0.02], [0.35, 0], [0.55, 0.03], [0.8, 0.10], [1, 0.20]], tail: [[0, 0.13], [0.25, 0.02], [0.5, 0], [0.72, 0.035], [1, 0.05]],
    zFs: -1.76, zRs: 1.72, pF: 0.60, pR: 0.50, door: [-0.63, 0.56], zA: -0.93, zB: -0.17, zC: 0.60, zD: 1.72, cA: 0.20, cB: 0.10, cC: 0.08, cD: 0.16,
    bF: 0.775, bR: 0.73, rF: 0.545, rR: 0.52, win: [[0.035, 0.05, 0.54, 0.62], [0.565, 0.66, 0.83, 0.86]], roofDrop: 0.045, archGap: 0.05, fall: 0.05, bb: 0.055, lip: 0.045, exh: [[-0.52, 0.27], [0.52, 0.27]], seat: 0.22,
  },
  { // Hatch: short, upright, roof runs to the tail
    yT: [[-1.98, 0.71], [-1.6, 0.80], [-1.22, 0.865], [-0.6, 0.915], [0.5, 0.955], [1.3, 0.985], [1.98, 0.965]],
    W: [[-1.98, 0.83], [-1.22, 0.88], [-0.3, 0.85], [0.5, 0.855], [1.3, 0.885], [1.98, 0.81]],
    yB: [[-1.98, 0.21], [-1.2, 0.20], [0, 0.185], [1.3, 0.20], [1.98, 0.28]], crown: [[-1.98, 0.04], [-1.2, 0.09], [-0.9, 0.075], [1.3, 0.03], [1.98, 0.02]],
    prof: [[0, 0.935], [0.16, 0.97], [0.42, 0.985], [0.68, 1.0], [0.74, 0.985], [1, 0.955]], hip: 0.022, rr: 0.10, bw: 0.62,
    nose: [[0, 0.07], [0.12, 0.015], [0.35, 0], [0.6, 0.025], [0.82, 0.07], [1, 0.15]], tail: [[0, 0.10], [0.25, 0.01], [0.45, 0], [0.62, 0.04], [1, 0.06]],
    zFs: -1.62, zRs: 1.72, pF: 0.58, pR: 0.42, door: [-0.70, 0.50], zA: -1.03, zB: -0.36, zC: 1.40, zD: 1.86, cA: 0.20, cB: 0.10, cC: 0.07, cD: 0.10,
    bF: 0.745, bR: 0.70, rF: 0.575, rR: 0.545, win: [[0.035, 0.03, 0.495, 0.45], [0.525, 0.48, 0.86, 0.80]], roofDrop: 0.05, archGap: 0.05, fall: 0.025, flare: [0.032, 0.012], exh: [[0.42, 0.27], [0.52, 0.27]], pipe: 0.036, seat: 0.12,
  },
  { // Pickup: tall, square shouldered, open bed
    yT: [[-2.51, 1.00], [-2.0, 1.06], [-1.56, 1.09], [-0.7, 1.115], [0.7, 1.13], [2.51, 1.13]],
    W: [[-2.51, 0.90], [-1.56, 0.945], [-0.4, 0.92], [0.6, 0.92], [1.52, 0.945], [2.51, 0.90]],
    yB: [[-2.51, 0.36], [-1.5, 0.35], [0, 0.34], [1.5, 0.35], [2.51, 0.42]], crown: [[-2.51, 0.03], [-1.5, 0.07], [-0.9, 0.065], [2.51, 0.0]],
    prof: [[0, 0.95], [0.14, 0.975], [0.4, 0.985], [0.62, 1.0], [0.68, 0.982], [1, 0.965]], hip: 0.015, rr: 0.075, bw: 0.70,
    nose: [[0, 0.07], [0.10, 0.0], [0.30, 0], [0.36, 0.045], [0.9, 0.06], [1, 0.11]], tail: [[0, 0.07], [0.12, 0], [0.27, 0], [0.31, 0.06], [1, 0.07]],
    zFs: -2.06, zRs: 2.06, pF: 0.42, pR: 0.26, door: [-0.80, 0.42], zA: -1.13, zB: -0.55, zC: 0.66, zD: 0.80, cA: 0.15, cB: 0.09, cC: 0.03, cD: 0.03,
    bF: 0.80, bR: 0.80, rF: 0.655, rR: 0.655, win: [[0.045, 0.04, 0.735, 0.70], [0.785, 0.745, 0.945, 0.94]], roofDrop: 0.05, archGap: 0.075, bed: [0.90, 2.40, 0.66], mould: true, flare: [0.075, 0.035], handle: 'black', dome: 2, exh: [[0.62, 0.40]], beam: 0.12, aerial: false, seat: 0.10,
  },
  { // Muscle: long bonnet, short deck, kicked-up rear quarters
    yT: [[-2.39, 0.80], [-1.9, 0.86], [-1.44, 0.895], [-0.6, 0.915], [0.35, 0.92], [1.2, 1.0], [1.7, 1.0], [2.39, 0.95]],
    W: [[-2.39, 0.88], [-1.44, 0.93], [-0.4, 0.905], [0.5, 0.905], [1.34, 0.955], [2.39, 0.88]],
    yB: [[-2.39, 0.22], [-1.4, 0.20], [0, 0.18], [1.4, 0.20], [2.39, 0.28]], crown: [[-2.39, 0.025], [-1.4, 0.075], [-0.8, 0.07], [1.4, 0.04], [2.39, 0.02]],
    prof: [[0, 0.93], [0.16, 0.965], [0.45, 0.985], [0.70, 1.0], [0.76, 0.975], [1, 0.95]], hip: 0.032, rr: 0.095, bw: 0.70,
    nose: [[0, 0.10], [0.14, 0.02], [0.34, 0], [0.42, 0.03], [0.9, 0.02], [1, 0.05]], tail: [[0, 0.12], [0.25, 0.02], [0.42, 0], [0.50, 0.05], [0.9, 0.02], [1, 0.03]],
    zFs: -1.90, zRs: 1.84, pF: 0.44, pR: 0.40, door: [-0.50, 0.72], zA: -0.76, zB: -0.10, zC: 0.72, zD: 1.60, cA: 0.18, cB: 0.09, cC: 0.07, cD: 0.13,
    bF: 0.785, bR: 0.735, rF: 0.585, rR: 0.55, win: [[0.035, 0.05, 0.62, 0.70], [0.65, 0.74, 0.80, 0.85]], roofDrop: 0.045, archGap: 0.05, flare: [0.032, 0.012], handle: 'chrome', belt: 'chrome', dome: 3, lip: 0.035, exh: [[-0.52, 0.27], [0.52, 0.27]], seat: 0.22,
  },
  { // Supercar: cab forward wedge, engine under a louvred cover behind the seats
    yT: [[-2.22, 0.53], [-1.75, 0.655], [-1.33, 0.755], [-0.7, 0.76], [0.3, 0.80], [1.31, 0.915], [1.8, 0.925], [2.22, 0.90]],
    W: [[-2.22, 0.93], [-1.33, 0.965], [-0.35, 0.925], [0.4, 0.935], [1.31, 0.985], [2.22, 0.93]],
    yB: [[-2.22, 0.17], [-1.3, 0.165], [0, 0.15], [1.3, 0.17], [2.22, 0.27]], crown: [[-2.22, 0.02], [-1.3, 0.03], [-0.8, 0.04], [1.3, 0.02], [2.22, 0.01]],
    prof: [[0, 0.95], [0.16, 0.985], [0.40, 1.0], [0.52, 0.972], [0.74, 0.985], [1, 0.95]], hip: 0.03, rr: 0.085, bw: 0.69,
    nose: [[0, 0.10], [0.12, 0.0], [0.35, 0.03], [0.6, 0.13], [1, 0.30]], tail: [[0, 0.20], [0.28, 0.05], [0.55, 0], [0.8, 0.02], [1, 0.0]],
    zFs: -1.79, zRs: 1.80, pF: 0.56, pR: 0.36, door: [-0.80, 0.42], zA: -1.22, zB: -0.30, zC: 0.32, zD: 1.52, cA: 0.24, cB: 0.12, cC: 0.06, cD: 0.10,
    bF: 0.80, bR: 0.66, rF: 0.565, rR: 0.52, win: [[0.05, 0.08, 0.56, 0.80]], roofDrop: 0.035, archGap: 0.045, fall: 0.03, bb: 0.03, lip: 0.02, exh: [[-0.11, 0.50], [0.11, 0.50]], pipe: 0.055, seat: 0.02, low: 0.10, aerial: false,
  },
  { // Roadster: no roof at all, roll hoops, short rounded tail
    yT: [[-2.11, 0.63], [-1.7, 0.735], [-1.27, 0.80], [-0.6, 0.835], [0.4, 0.86], [1.25, 0.915], [1.7, 0.90], [2.11, 0.85]],
    W: [[-2.11, 0.86], [-1.27, 0.925], [-0.3, 0.89], [0.45, 0.895], [1.25, 0.94], [2.11, 0.85]],
    yB: [[-2.11, 0.19], [-1.3, 0.18], [0, 0.165], [1.3, 0.18], [2.11, 0.26]], crown: [[-2.11, 0.04], [-1.3, 0.085], [-0.7, 0.06], [0.7, 0.05], [2.11, 0.045]],
    prof: [[0, 0.93], [0.16, 0.965], [0.42, 0.985], [0.62, 1.0], [0.70, 0.985], [1, 0.95]], hip: 0.035, rr: 0.115, bw: 0.68,
    nose: [[0, 0.10], [0.12, 0.02], [0.34, 0], [0.55, 0.03], [0.8, 0.12], [1, 0.24]], tail: [[0, 0.16], [0.28, 0.03], [0.5, 0], [0.75, 0.03], [1, 0.10]],
    zFs: -1.72, zRs: 1.70, pF: 0.64, pR: 0.58, door: [-0.60, 0.54], zA: -0.72, zB: -0.24, zC: 0.66, zD: 0.80, cA: 0.18, cB: 0.10, cC: 0.03, cD: 0.04,
    bF: 0.765, bR: 0.74, rF: 0.60, rR: 0.60, win: [], roofDrop: 0.03, archGap: 0.05, open: true, zDeck: 1.10, lip: 0.022, exh: [[-0.56, 0.27], [-0.45, 0.27], [0.45, 0.27], [0.56, 0.27]], pipe: 0.036, seat: 0.24, low: 0.05, aerial: false,
  },
  { // Bubble: round everything, wings standing proud of a narrow body
    yT: [[-2.02, 0.60], [-1.75, 0.745], [-1.2, 0.86], [-0.6, 0.905], [0.5, 0.925], [1.2, 0.885], [1.7, 0.76], [2.02, 0.62]],
    W: [[-2.02, 0.64], [-1.2, 0.715], [-0.3, 0.765], [0.5, 0.765], [1.2, 0.725], [2.02, 0.64]],
    yB: [[-2.02, 0.28], [-1.2, 0.25], [0, 0.235], [1.2, 0.25], [2.02, 0.30]], crown: [[-2.02, 0.09], [-1.3, 0.165], [-0.8, 0.12], [1.2, 0.17], [2.02, 0.12]],
    prof: [[0, 0.95], [0.25, 0.985], [0.5, 1.0], [0.75, 0.985], [1, 0.93]], hip: 0.115, rr: 0.15, bw: 0.45,
    nose: [[0, 0.16], [0.2, 0.05], [0.4, 0], [0.65, 0.03], [1, 0.15]], tail: [[0, 0.18], [0.2, 0.05], [0.4, 0], [0.65, 0.04], [1, 0.18]],
    zFs: -1.60, zRs: 1.60, pF: 0.74, pR: 0.74, door: [-0.66, 0.46], zA: -0.76, zB: -0.34, zC: 0.50, zD: 1.28, cA: 0.20, cB: 0.13, cC: 0.13, cD: 0.24,
    bF: 0.575, bR: 0.50, rF: 0.455, rR: 0.42, rw: 0.62, rq: 0.42, win: [[0.05, 0.05, 0.60, 0.58], [0.64, 0.62, 0.90, 0.87]], roofDrop: 0.115, archGap: 0.045, bb: 0.10, sb: 0.045, flare: [0.045, 0.028], handle: 'chrome', belt: 'chrome', dome: -1, exh: [[-0.17, 0.27], [0.17, 0.27]], pipe: 0.026, seat: 0.12,
  },
  { // Rally: three upright boxes, bulged arches
    yT: [[-2.22, 0.74], [-1.75, 0.835], [-1.32, 0.885], [-0.6, 0.925], [0.5, 0.95], [1.3, 0.985], [2.22, 0.965]],
    W: [[-2.22, 0.84], [-1.32, 0.90], [-0.4, 0.865], [0.5, 0.865], [1.26, 0.90], [2.22, 0.83]],
    yB: [[-2.22, 0.23], [-1.3, 0.22], [0, 0.205], [1.3, 0.22], [2.22, 0.29]], crown: [[-2.22, 0.03], [-1.3, 0.055], [-0.8, 0.05], [1.3, 0.025], [2.22, 0.015]],
    prof: [[0, 0.94], [0.16, 0.975], [0.42, 0.985], [0.67, 1.0], [0.72, 0.98], [1, 0.96]], hip: 0.032, rr: 0.075, bw: 0.66,
    nose: [[0, 0.08], [0.12, 0.01], [0.36, 0], [0.44, 0.04], [0.85, 0.07], [1, 0.12]], tail: [[0, 0.10], [0.25, 0.01], [0.44, 0], [0.50, 0.04], [1, 0.07]],
    zFs: -1.78, zRs: 1.72, pF: 0.46, pR: 0.40, door: [-0.70, 0.20], zA: -0.98, zB: -0.36, zC: 0.80, zD: 1.36, cA: 0.17, cB: 0.09, cC: 0.06, cD: 0.10,
    bF: 0.765, bR: 0.735, rF: 0.60, rR: 0.575, win: [[0.04, 0.05, 0.44, 0.42], [0.47, 0.45, 0.80, 0.84]], roofDrop: 0.045, archGap: 0.055, flare: [0.05, 0.026], lines: [0.92], dome: 2, lip: 0.0, exh: [[0.55, 0.28]], pipe: 0.055, seat: 0.02,
  },
  { // Tuner: the cabin sits almost on the back axle
    yT: [[-2.29, 0.64], [-1.85, 0.745], [-1.4, 0.805], [-0.6, 0.85], [0.4, 0.885], [1.22, 0.965], [1.75, 0.965], [2.29, 0.92]],
    W: [[-2.29, 0.87], [-1.4, 0.93], [-0.4, 0.89], [0.5, 0.895], [1.22, 0.955], [2.29, 0.87]],
    yB: [[-2.29, 0.19], [-1.4, 0.185], [0, 0.165], [1.3, 0.185], [2.29, 0.27]], crown: [[-2.29, 0.035], [-1.4, 0.09], [-0.7, 0.08], [1.4, 0.035], [2.29, 0.02]],
    prof: [[0, 0.935], [0.18, 0.97], [0.46, 0.982], [0.70, 1.0], [0.76, 0.985], [1, 0.945]], hip: 0.045, rr: 0.115, bw: 0.68,
    nose: [[0, 0.09], [0.12, 0.01], [0.35, 0], [0.55, 0.05], [0.8, 0.13], [1, 0.25]], tail: [[0, 0.15], [0.28, 0.02], [0.5, 0], [0.75, 0.03], [1, 0.06]],
    zFs: -1.86, zRs: 1.70, pF: 0.58, pR: 0.50, door: [-0.48, 0.70], zA: -0.70, zB: 0.02, zC: 0.76, zD: 1.72, cA: 0.20, cB: 0.11, cC: 0.09, cD: 0.18,
    bF: 0.775, bR: 0.72, rF: 0.55, rR: 0.51, win: [[0.04, 0.05, 0.60, 0.68], [0.625, 0.71, 0.80, 0.84]], roofDrop: 0.055, archGap: 0.045, fall: 0.055, bb: 0.055, dome: 2, lip: 0.02, exh: [[0.52, 0.29]], pipe: 0.062, seat: 0.30, aerial: false,
  },
  { // Micro: a tall egg on four small wheels
    yT: [[-1.49, 0.80], [-1.2, 0.90], [-0.8, 0.955], [0.3, 0.99], [1.0, 1.01], [1.49, 1.0]],
    W: [[-1.49, 0.73], [-0.99, 0.785], [-0.2, 0.765], [0.4, 0.765], [0.97, 0.79], [1.49, 0.73]],
    yB: [[-1.49, 0.25], [-0.99, 0.235], [0, 0.225], [0.97, 0.235], [1.49, 0.29]], crown: [[-1.49, 0.04], [-0.9, 0.08], [1.0, 0.03], [1.49, 0.02]],
    prof: [[0, 0.95], [0.16, 0.98], [0.42, 0.99], [0.64, 1.0], [0.70, 0.98], [1, 0.94]], hip: 0.022, rr: 0.11, bw: 0.55,
    nose: [[0, 0.07], [0.14, 0.01], [0.36, 0], [0.7, 0.03], [1, 0.09]], tail: [[0, 0.07], [0.2, 0.0], [0.45, 0], [1, 0.04]],
    zFs: -1.325, zRs: 1.31, pF: 0.36, pR: 0.30, door: [-0.63, 0.40], zA: -1.09, zB: -0.52, zC: 1.02, zD: 1.41, cA: 0.17, cB: 0.10, cC: 0.07, cD: 0.07,
    bF: 0.665, bR: 0.635, rF: 0.535, rR: 0.515, win: [[0.045, 0.03, 0.56, 0.52], [0.595, 0.555, 0.86, 0.84]], roofDrop: 0.075, archGap: 0.045, fall: 0.02, flare: [0.045, 0.014], mould: true, dome: -1, exh: [[0.38, 0.27]], pipe: 0.024, seat: 0.03,
  },
  { // Van: snub nose, blind cargo box
    yT: [[-2.46, 0.98], [-2.1, 1.06], [-1.5, 1.10], [0.5, 1.12], [2.46, 1.12]],
    W: [[-2.46, 0.91], [-1.58, 0.965], [-0.4, 0.955], [1.44, 0.965], [2.46, 0.94]],
    yB: [[-2.46, 0.27], [-1.5, 0.26], [0, 0.245], [1.44, 0.26], [2.46, 0.33]], crown: [[-2.46, 0.04], [-1.9, 0.06], [2.46, 0.0]],
    prof: [[0, 0.95], [0.14, 0.975], [0.36, 0.985], [0.56, 1.0], [0.62, 0.985], [1, 0.97]], hip: 0.016, rr: 0.06, bw: 0.72,
    nose: [[0, 0.06], [0.12, 0.0], [0.38, 0], [0.46, 0.04], [0.85, 0.07], [1, 0.12]], tail: [[0, 0.05], [0.10, 0.0], [0.24, 0], [0.28, 0.05], [1, 0.05]],
    zFs: -2.03, zRs: 2.12, pF: 0.42, pR: 0.18, door: [-1.14, -0.16], zA: -2.06, zB: -1.38, zC: 2.33, zD: 2.40, cA: 0.20, cB: 0.12, cC: 0.02, cD: 0.02,
    bF: 0.855, bR: 0.885, rF: 0.765, rR: 0.80, win: [[0.035, 0.03, 0.365, 0.255]], roofDrop: 0.06, archGap: 0.055, flare: [0.03, 0.010], handle: 'black', dome: -1, exh: [[0.60, 0.30]], pipe: 0.032, seat: -0.88, lines: [-0.10, 0.92], fline: [0.52], postR: true, beam: 0.06, bbox: true,
  },
  { // Offroader: flat panes, square arches, spare wheel hung on the tailgate
    yT: [[-2.04, 1.10], [-1.6, 1.145], [-0.8, 1.16], [0.5, 1.17], [2.04, 1.17]],
    W: [[-2.04, 0.79], [-1.23, 0.82], [-0.4, 0.83], [0.5, 0.835], [1.23, 0.835], [2.04, 0.82]],
    yB: [[-2.04, 0.46], [-1.23, 0.42], [0, 0.40], [1.23, 0.42], [2.04, 0.47]], crown: [[-2.04, 0.02], [-0.9, 0.035], [2.04, 0.0]],
    prof: [[0, 0.97], [0.12, 0.985], [0.5, 0.995], [0.74, 1.0], [0.78, 0.985], [1, 0.975]], hip: 0.012, rr: 0.05, bw: 0.68,
    nose: [[0, 0.03], [0.10, 0.0], [0.30, 0.0], [0.34, 0.05], [1, 0.07]], tail: [[0, 0.04], [0.10, 0], [0.24, 0], [0.28, 0.06], [1, 0.06]],
    zFs: -1.735, zRs: 1.755, pF: 0.24, pR: 0.18, door: [-0.71, 0.36], zA: -0.80, zB: -0.60, zC: 1.88, zD: 1.95, cA: 0.05, cB: 0.05, cC: 0.02, cD: 0.02,
    bF: 0.745, bR: 0.74, rF: 0.66, rR: 0.65, win: [[0.035, 0.035, 0.42, 0.41], [0.455, 0.445, 0.93, 0.93]], roofDrop: 0.045, archGap: 0.075, mould: true, flare: [0.10, 0.075], handle: 'black', dome: 2, exh: [[0.55, 0.44]], pipe: 0.034, seat: 0.05, beam: 0.18, aerial: false,
  },
];

const shapes = [];
export function shapeOf(style) {
  if (shapes[style]) return shapes[style];
  const S = STYLES[style], q = SHAPES[style], g = { fall: 0.01, bb: 0.03, sb: 0.028, lip: 0, dome: 0, pipe: 0.045, handle: 'gloss', belt: 'gloss', beam: 0, low: 0, lines: [], aerial: true, ...q, S, style };
  for (const k of ['yT', 'W', 'yB', 'crown', 'prof', 'nose', 'tail']) g[k] = curve(q[k]);
  g.zNose = -S.L / 2; g.zTail = S.L / 2; g.zf = S.zf; g.zr = S.zf + S.wb; g.Ra = S.r + q.archGap;
  const cx = (z) => { const a = Math.abs(z - g.zf), b = Math.abs(z - g.zr), d = Math.min(a, b); return sm(1 - d / (g.Ra * 1.75)); };
  /** half width at a height */
  g.X = (z, y) => { const b = g.yB(z), f = clamp((y - b) / (g.yT(z) - b), 0, 1); return g.W(z) * g.prof(f) + g.hip * cx(z) * sm(1.15 - Math.abs(f - 0.5) * 1.6); };
  g.topY = (x, z) => { const w = g.W(z) - g.rr - 0.03; return g.yT(z) + g.crown(z) * (1 - Math.min(1, (x / w) ** 2)); };
  /** side skin: v 0..1 sill to the top of the shoulder radius, 1..2 inwards to innerX */
  const inner = curve([[g.zA - 0.16, g.bw], [g.zA + g.cA, g.bF + 0.012], [g.zD - g.cD, g.bR + 0.012], [g.zD + 0.1, g.bed ? g.bR : g.bw]]);
  g.innerX = (z) => (g.bed && z > g.bed[0] - 0.12 ? g.W(z) - g.rr - 0.05 : inner(z));
  g.side = (z, v, yb) => {
    const ys = g.yT(z) - g.rr, y0 = yb ?? g.yB(z);
    if (v <= 0.72) { const y = lerp(y0, ys, v / 0.72); return [g.X(z, y), y, z]; }
    const xs = g.X(z, ys), xe = xs - g.rr;
    if (v <= 1) { const a = (v - 0.72) / 0.28 * Math.PI / 2; const x = xs - g.rr * (1 - Math.cos(a)); return [x, ys + (g.topY(xe, z) - ys) * Math.sin(a), z]; }
    const x = lerp(xe, Math.min(g.innerX(z), xe - 0.004), v - 1); return [x, g.topY(x, z), z];
  };
  /** end skin: a -1..1 across (0 centre), v as for the side; e = -1 nose, +1 tail; off = push out */
  const end = (e) => {
    const zs = e < 0 ? g.zFs : g.zRs, zt = e < 0 ? g.zNose : g.zTail, p = e < 0 ? g.pF : g.pR, pr = e < 0 ? g.nose : g.tail;
    const lead = (sn, f, arc) => { const cs = Math.sqrt(Math.max(0, 1 - sn * sn)), z0 = zt - e * (pr(f) + arc); return zs + (z0 - zs) * Math.pow(cs, p); };
    const fn = (a, v, off = 0) => {
      const s = g.side(zs, Math.min(v, 1)), b = g.yB(zs), f = clamp((s[1] - b) / (g.topY(s[0], zs) - b), 0, 1), arc = v > 0.72 ? g.rr * 0.8 * (1 - Math.cos((v - 0.72) / 0.28 * Math.PI / 2)) : 0;
      const ph = a * Math.PI / 2, sn = Math.sin(Math.abs(ph)), k = Math.pow(sn, p), x = s[0] * k, z = lead(sn, f, arc), y = b + f * (g.topY(x, (z + zs) / 2) - b) - (1 - k) * 0.0;
      return [Math.sign(a) * (x + off * sn), y, z + e * off * Math.cos(ph)];
    };
    /** z of the top edge at a given x */
    fn.edge = (x) => { const s = g.side(zs, 1); return lead(Math.pow(Math.min(1, Math.abs(x) / s[0]), 1 / p), 1, g.rr * 0.8); };
    fn.aAt = (x) => Math.asin(Math.pow(Math.min(1, Math.abs(x) / g.side(zs, 1)[0]), 1 / p)) / (Math.PI / 2);
    fn.vAt = (y) => { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fn(0, m)[1] < y) lo = m; else hi = m; } return (lo + hi) / 2; };
    fn.zs = zs; return fn;
  };
  g.front = end(-1); g.rear = end(1);
  /** greenhouse: windscreen, side and rear glass share edges; t 0 belt .. 1 roof edge */
  const H = S.H, yr = (x, z) => H - g.roofDrop - 0.05 * (x / g.rF) ** 2 - g.fall * sm((z - g.zB) / (g.zC - g.zB));
  g.roofEdgeY = yr;
  g.screen = (a, t) => { const x0 = a * g.bF, z0 = g.zA + g.cA * a * a, y0 = g.topY(x0, z0) - 0.012, x1 = a * g.rF, z1 = g.zB + g.cB * a * a, b = Math.sin(Math.PI * t) * 0.035 * (1 - a ** 6); return [lerp(x0, x1, t), lerp(y0, yr(x1, z1), t) + b * 0.8, lerp(z0, z1, t) - b * 0.6]; };
  g.back = (a, t) => { const x0 = a * g.bR, z0 = g.zD - g.cD * a * a, y0 = g.topY(x0, z0) - 0.012, x1 = a * g.rR, z1 = g.zC - g.cC * a * a, b = Math.sin(Math.PI * t) * g.bb * (1 - a ** 6); return [lerp(x0, x1, t), lerp(y0, yr(x1, z1), t) + b * 0.8, lerp(z0, z1, t) + b * 0.6]; };
  g.flank = (s, t) => { const z0 = lerp(g.zA + g.cA, g.zD - g.cD, s), x0 = lerp(g.bF, g.bR, sm(s)), y0 = g.topY(x0, z0) - 0.012, z1 = lerp(g.zB + g.cB, g.zC - g.cC, s), x1 = lerp(g.rF, g.rR, s) + Math.sin(Math.PI * s) * 0.012, b = Math.sin(Math.PI * t) * g.sb * sm(s / 0.2) * sm((1 - s) / 0.2); return [lerp(x0, x1, t) + b, lerp(y0, yr(x1, z1), t) + b * 0.3, lerp(z0, z1, t)]; };
  g.roof = (a, s) => { // a across, s front..back, crowned and rounded into the rails
    const xf = lerp(g.rF, g.rR, s) + Math.sin(Math.PI * s) * 0.012, x = a * xf, zf = g.zB + g.cB * a * a, zb = g.zC - g.cC * a * a, z = lerp(zf, zb, s), r = Math.min(1, (1 - Math.abs(a)) / (g.rw || 0.20)), q = Math.min(1, s / (g.rq || 0.10), (1 - s) / (g.rq || 0.10));
    return [x, yr(x, z) + g.roofDrop * Math.sqrt(1 - (1 - r) ** 2) * Math.sqrt(1 - (1 - q) ** 2), z];
  };
  { // where the driver sits (ground space): hip point, size factor, steering wheel centre
    const y = g.yT(0) - 0.38 - g.low, z = g.seat, roof = g.open ? 1.24 : H - g.roofDrop * 0.5 - 0.05, k = clamp((roof - y) / 1.0, 0.62, 0.98), x = Math.min(0.38, lerp(g.bF, g.rF, 0.62) - 0.27 * k - 0.03);
    g.seat3 = { x, y, z, k, wheel: [-x, y + 0.35 * k + 0.03, z - 0.44] };
  }
  g.decal = decalFit(g, style);
  const [d0, d1] = g.door, Y = -COM_H;
  g.hinge = (i) => [ // axis o + axis, how acceleration and wind push it, rest angle while loose
    { o: [g.X(g.zFs, 0.4) - 0.05, 0.42 + Y, g.zFs], axis: [0.12, 0, -1], k: [0.3, -0.5, 0], wind: 0.012, rest: 0.16, max: 0.34 },
    { o: [-g.X(g.zRs, 0.4) + 0.05, 0.42 + Y, g.zRs], axis: [0.12, 0, 1], k: [0.3, -0.5, 0], wind: 0.012, rest: 0.16, max: 0.34 },
    { o: [0, g.topY(0, g.zA - 0.1) + Y, g.zA - 0.08], axis: [1, 0, 0], k: [0, -0.9, 0.35], wind: 0.05, rest: 0.14, max: 1.05 },
    g.bed || g.bbox || style === 11 ? { o: [0, 0.68 + Y, g.zTail - 0.08], axis: [1, 0, 0], k: [0, -0.8, -0.4], wind: 0, rest: 1.0, max: 1.6 }
      : { o: [0, g.topY(0, g.zD) + Y, g.zD + 0.02], axis: [-1, 0, 0], k: [0, -0.9, -0.4], wind: 0.015, rest: 0.22, max: 0.9 },
    { o: [-g.X(d0, 0.6), 0.6 + Y, d0], axis: [0, -1, 0], k: [-0.9, 0, 0.6], wind: -0.02, rest: 0.22, max: 1.05 },
    { o: [g.X(d0, 0.6), 0.6 + Y, d0], axis: [0, 1, 0], k: [0.9, 0, 0.6], wind: -0.02, rest: 0.22, max: 1.05 },
    null, null][i] || { o: [0, 0, 0], axis: [0, 1, 0], k: [0, 0, 0], wind: 0, rest: 0, max: 0.1 };
  g.exhausts = g.exh.map(([x, y]) => [x, y + Y, g.zTail - (style === 2 || style === 1 ? 0.02 : 0.03)]);
  return (shapes[style] = g);
}

/** Where stickers go on each car, in metres of ground space. Slots: 1 bonnet, 2 roof, 3 boot, 4/5 left/right side.
 *  w, h   the whole panel, as seen by somebody reading it: long stripes use all of it (the nose and tail skins included)
 *  main   [x, y, w, h] the clear, flat part inside it, where a badge or number belongs
 *  mid    where the centre line of the car runs (tops only), so stripes line up from nose to tail
 *  z0     tops: car station (z) of the end nearest the nose. zN, zT: the car's own ends
 *  sides also know the body: belt(x) and sill(x) heights and the wheel arches, x from the front of the panel. */
const DROP = 0.42;
function decalFit(g, style) {
  const f = {}, H = g.S.H, ends = { zN: g.zNose, zT: g.zTail };
  { // sides: the clear part lies between the arches, or on the blind box of the van
    const van = !!g.bbox, zc = van ? 1.02 : (g.zf + g.zr) / 2, z0 = g.zFs, L = g.zRs - g.zFs; let top = 0, low = 9;
    for (let k = 0; k <= 20; k++) { const z = z0 + L * k / 20; top = Math.max(top, g.yT(z)); low = Math.min(low, g.yB(z)); }
    const y1 = van ? H - 0.14 : top, y0 = low, h = y1 - y0;
    const m0 = van ? 1.29 : g.yB(zc) + (g.yT(zc) - g.yB(zc)) * ({ 7: 0.36, 9: 0.375 }[style] || 0.15), m1 = van ? H - 0.20 : g.yT(zc) - g.rr * 0.55, free = van ? 2.05 : g.zr - g.zf - g.Ra * 2 - 0.10, cx = zc - z0;
    f.sides = { ...ends, w: L, h, z0, main: [cx - free / 2, y1 - m1, free, m1 - m0], belt: (x) => y1 - g.yT(z0 + x), sill: (x) => y1 - g.yB(z0 + x), arches: [g.zf, g.zr].map((z) => ({ x: z - z0, y: y1 - g.S.r, r: g.Ra + (g.flare ? g.flare[0] : 0) })),
      map: (p, u, v) => [(p[2] - z0) / L, v > 1.01 ? -0.6 : (y1 - p[1]) / h, p[0] < 0 ? 4 : 5] };   // beyond the shoulder the skin lies flat: nothing goes there
  }
  { // bonnet: read from in front, top towards the windscreen; carries on down over the nose
    const w = g.bw * 2, e = g.front.edge(0), a = e - DROP, b = g.zA - 0.05, h = b - a, m0 = e + 0.05, m1 = g.zA - 0.12;
    const at = (x, z) => [0.5 - x / w, (b - z) / h, 1];
    f.bonnet = { ...ends, w, h, z0: a, mid: w / 2, main: [w * 0.03, b - m1, w * 0.94, m1 - m0], map: (p) => at(p[0], p[2]), end: (p) => { const q = g.front.edge(p[0]); return at(p[0], q - Math.max(0, g.topY(p[0], q) - p[1])); } };
  }
  if (!g.open) { // roof: read from behind
    const w = (g.rF + g.rR) * 0.98, a = g.zB - 0.06, b = g.zC + (style === 1 ? 0.22 : 0.05), h = b - a, m0 = style === 7 ? 0.29 : g.zB + 0.10, m1 = g.zC - 0.08;
    f.roof = { ...ends, w, h, z0: a, mid: w / 2, main: [w * 0.04, m0 - a, w * 0.92, m1 - m0], map: (p) => [0.5 + p[0] / w, (p[2] - a) / h, 2] };
  }
  const back = { 1: [0, 1.06, 0.60, 0.955], 2: [0, 1.36, 0.66, 1.085], 9: [0, 1.00, 0.67, 0.985], 10: [0, 1.36, 0.79, 1.085], 11: [-0.565, 0.36, 0.70, 1.12] }[style];
  if (back) { // upright tail: the panel hangs from the belt line
    const [cx, mw, y0, y1] = back, w = g.bw * 2, t = g.yT(g.zTail) + 0.01, h = t - g.yB(g.zTail);
    f.boot = { ...ends, w, h, z0: g.zTail, mid: w / 2, tail: true, main: [w / 2 + cx - mw / 2, t - y1, mw, y1 - y0], map: (p) => [0.5 + p[0] / w, (t - p[1]) / h, 3] };
  } else { // boot lid, then down over the tail
    const w = g.bw * 2, e = g.rear.edge(0), a = Math.max(g.zD + 0.02, g.zDeck ? g.zD : -9), h = e + DROP - a, m0 = style === 6 ? 1.675 : Math.max(g.zD + 0.05, g.zDeck ?? -9) + 0.01, m1 = style === 6 ? e + 0.20 : e - 0.012,   // the round tail has no flat lid: use the curve below the louvres
       at = (x, z) => [0.5 + x / w, (z - a) / h, 3];
    f.boot = { ...ends, w, h, z0: a, mid: w / 2, main: [w * 0.03, m0 - a, w * 0.94, m1 - m0], map: (p) => at(p[0], p[2]), end: (p) => { const q = g.rear.edge(p[0]); return at(p[0], q + Math.max(0, g.topY(p[0], q) - p[1])); } };
  }
  return f;
}

// ---------------------------------------------------------------- materials (linear colour, paint, rough, metal, lamp id)
const C = (r, g = r, b = r) => [r, g, b];
export const M = {
  paint: { c: C(0.8), p: 1, r: 0.36, m: 0.30 }, paintDark: { c: C(0.36), p: 1, r: 0.5, m: 0.2 },
  black: { c: C(0.012), p: 0, r: 0.62, m: 0 }, gloss: { c: C(0.008), p: 0, r: 0.16, m: 0 }, void: { c: C(0.004), p: 0, r: 0.95, m: 0 },
  rubber: { c: C(0.016), p: 0, r: 0.88, m: 0 }, chrome: { c: C(0.62, 0.63, 0.65), p: 0, r: 0.14, m: 1 }, metal: { c: C(0.22), p: 0, r: 0.45, m: 0.9 }, steel: { c: C(0.07), p: 0, r: 0.55, m: 0.7 },
  rim: { c: C(0.42, 0.43, 0.45), p: 0, r: 0.28, m: 0.95 }, rimDark: { c: C(0.035), p: 0, r: 0.35, m: 0.7 },
  cloth: { c: C(0.022, 0.020, 0.020), p: 0, r: 0.9, m: 0 }, seat: { c: C(0.05, 0.036, 0.028), p: 0, r: 0.75, m: 0 }, skin: { c: C(0.03), p: 0, r: 0.7, m: 0 }, helmet: { c: C(0.5), p: 1, r: 0.3, m: 0.1 },
  head: { c: C(0.55, 0.57, 0.60), p: 0, r: 0.12, m: 0.4, e: 1 }, bowl: { c: C(0.16, 0.165, 0.175), p: 0, r: 0.22, m: 0.9 }, tail: { c: C(0.13, 0.006, 0.006), p: 0, r: 0.12, m: 0, e: 2 }, tailDark: { c: C(0.05, 0.003, 0.004), p: 0, r: 0.12, m: 0 },
  brake: { c: C(0.13, 0.006, 0.006), p: 0, r: 0.15, m: 0, e: 3 }, rev: { c: C(0.45), p: 0, r: 0.15, m: 0, e: 4 }, amber: { c: C(0.35, 0.10, 0.01), p: 0, r: 0.15, m: 0, e: 5 }, heat: { c: C(0.02), p: 0, r: 0.8, m: 0.4, e: 6 },
  plate: { c: C(0.55, 0.54, 0.48), p: 0, r: 0.45, m: 0 }, orange: { c: C(0.42, 0.13, 0.015), p: 0, r: 0.5, m: 0 }, white: { c: C(0.6, 0.6, 0.57), p: 0, r: 0.45, m: 0 }, stripe: { c: C(0.012), p: 0, r: 0.28, m: 0 }, caliper: { c: C(0.75, 0.42, 0.02), p: 0, r: 0.4, m: 0 },
  glass: { c: C(0.012, 0.016, 0.018), p: 0.14, r: 0.05, m: 0 }, tint: { c: C(0.008, 0.011, 0.012), p: 0.26, r: 0.05, m: 0 }, lens: { c: C(0.5, 0.52, 0.55), p: 0.10, r: 0.05, m: 0, e: 9 },
};

export class Builder {
  constructor() { this.parts = Array.from({ length: PANELS.length + 1 }, () => ({ pos: [], key: [], mat: [], idx: [], dec: [] })); this.panes = []; }
  /** Grid patch. fn(u, v) with u, v taken from arrays (or counts for 0..1). out = reference point the surface faces away from. */
  patch(fn, us, vs, mat, { panel = -1, group = 'a', mirror = false, away = null, inward = false, flange = null, depth = 0.028, radial = null, solid = false, decal = null } = {}) {
    const arr = (n) => (Array.isArray(n) ? n : Array.from({ length: n + 1 }, (_, i) => i / n)); us = arr(us); vs = arr(vs);
    const run = (sx, pan) => {
      const P = this.parts[pan < 0 ? PANELS.length : pan], base = P.pos.length / 3, nu = us.length, nv = vs.length, pts = [];
      for (const u of us) for (const v of vs) { const p = fn(u, v); pts.push([p[0] * sx, p[1], p[2]]); }
      const at = (i, j) => pts[i * nv + j];
      // orientation: total normal against the direction away from the reference point
      let ax = 0, ay = 0, az = 0, mx = 0, my = 0, mz = 0;
      for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) {
        const a = at(i, j), b = at(i + 1, j + 1), c = at(i + 1, j), d = at(i, j + 1);
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
        ax += uy * vz - uz * vy; ay += uz * vx - ux * vz; az += ux * vy - uy * vx;
      }
      for (const p of pts) { mx += p[0]; my += p[1]; mz += p[2]; } mx /= pts.length; my /= pts.length; mz /= pts.length;
      const ref = away ? [away[0] * sx, away[1], away[2]] : [0, 0.55, clamp(mz, -1.1, 1.1)];
      let s = ax * (mx - ref[0]) + ay * (my - ref[1]) + az * (mz - ref[2]) >= 0 ? 1 : -1; if (solid) { let k = 0; for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) { const a = at(i, j), b = at(i + 1, j + 1), c = at(i + 1, j), d = at(i, j + 1), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2]; k += (uy * vz - uz * vy) * (a[0] + b[0] - 2 * mx) + (uz * vx - ux * vz) * (a[1] + b[1] - 2 * my) + (ux * vy - uy * vx) * (a[2] + b[2] - 2 * mz); } s = k >= 0 ? 1 : -1; } // closed shapes: by volume
      if (radial) { let k = 0; const { o, ax: A } = radial;
        for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) { const a = at(i, j), b = at(i + 1, j + 1), c = at(i + 1, j), d = at(i, j + 1), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
          const m = [0, 1, 2].map((q) => (a[q] + b[q] + c[q] + d[q]) / 4 - (q ? o[q] : o[0] * sx)), h = m[0] * A[0] + m[1] * A[1] + m[2] * A[2]; k += (uy * vz - uz * vy) * (m[0] - A[0] * h) + (uz * vx - ux * vz) * (m[1] - A[1] * h) + (ux * vy - uy * vx) * (m[2] - A[2] * h); }
        s = k >= 0 ? 1 : -1; }
      if (inward) s = -s;
      this._push(P, pts, mat, group, decal, us, vs);
      for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) { const a = base + i * nv + j, b = a + nv, c = b + 1, d = a + 1; if (s > 0) P.idx.push(a, b, c, a, c, d); else P.idx.push(a, c, b, a, d, c); }
      if (flange) { // folded edges: the dark line you see in a panel gap
        const l = 1 / (Math.hypot(ax, ay, az) || 1), rev = s * l;
        const nAt = (i, j) => { const i0 = Math.max(0, i - 1), i1 = Math.min(nu - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nv - 1, j + 1), a = at(i0, j), b = at(i1, j), c = at(i, j0), d = at(i, j1);
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2]; let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const q = Math.hypot(x, y, z); if (q < 1e-9) return [ax * rev, ay * rev, az * rev]; return [x / q * s, y / q * s, z / q * s]; };
        const edge = (list) => { const b0 = P.pos.length / 3, pp = []; for (const [i, j] of list) { const p = at(i, j), n = nAt(i, j); pp.push(p, [p[0] - n[0] * depth, p[1] - n[1] * depth, p[2] - n[2] * depth]); } this._push(P, pp, M.void, 'f' + b0); for (let k = 0; k < list.length - 1; k++) { const a = b0 + k * 2; P.idx.push(a, a + 1, a + 3, a, a + 3, a + 2, a, a + 3, a + 1, a, a + 2, a + 3); } };
        if (flange.includes('l')) edge(us.map((_, i) => i).length ? vs.map((_, j) => [0, j]) : []); if (flange.includes('r')) edge(vs.map((_, j) => [nu - 1, j]));
        if (flange.includes('b')) edge(us.map((_, i) => [i, 0])); if (flange.includes('t')) edge(us.map((_, i) => [i, nv - 1]));
      }
    };
    run(1, panel);
    if (mirror) run(-1, panel === 5 ? 4 : panel === 7 ? 6 : panel);
    return this;
  }
  _push(P, pts, mat, group, decal, us, vs) { let k = 0; for (const p of pts) { const d = decal && (mat.p || decal.any) ? decal(p, us[Math.floor(k / vs.length)], vs[k % vs.length]) : null; k++; if (d) P.dec.push(d[0], d[1], d[2]); else P.dec.push(0, 0, 0); P.pos.push(p[0], p[1], p[2]); P.key.push(group); P.mat.push(mat); } }
  /** Solid from a list of convex-ish rings (loft), used for small parts. */
  box(cx, cy, cz, hx, hy, hz, mat, { panel = -1, mirror = false, rx = 0, taper = 1, group, decal = null } = {}) {
    const c = Math.cos(rx), s = Math.sin(rx), f = (x, y, z) => { const k = y > 0 ? taper : 1, X = x * hx * k, Y = y * hy, Z = z * hz * k; return [cx + X, cy + Y * c - Z * s, cz + Y * s + Z * c]; };
    const faces = [[(u, v) => f(1, v, u)], [(u, v) => f(-1, v, u)], [(u, v) => f(u, 1, v)], [(u, v) => f(u, -1, v)], [(u, v) => f(u, v, 1)], [(u, v) => f(u, v, -1)]];
    faces.forEach(([fn], i) => this.patch(fn, [-1, 1], [-1, 1], mat, { panel, mirror, decal, away: [cx, cy, cz], group: (group || 'b') + i + '|' + cx + '|' + cy + '|' + cz }));
    return this;
  }
  /** Tube or disc around an axis: profile [[r, along], ...] */
  lathe(o, axis, prof, n, mat, { panel = -1, mirror = false, group = 'l', inward = false } = {}) {
    const [ux, uz] = axis === 'z' ? [[1, 0, 0], [0, 1, 0]] : axis === 'x' ? [[0, 1, 0], [0, 0, 1]] : [[1, 0, 0], [0, 0, 1]], ax = axis === 'z' ? [0, 0, 1] : axis === 'x' ? [1, 0, 0] : [0, 1, 0];
    const mid = prof.reduce((a, p) => a + p[1], 0) / prof.length, flat = Math.max(...prof.map((p) => p[1])) - Math.min(...prof.map((p) => p[1])) < 0.02 && prof[0][0] < 1e-6;
    this.patch((u, i) => { const [r, h] = prof[i], a = u * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; return [o[0] + ux[0] * c + uz[0] * s + ax[0] * h, o[1] + ux[1] * c + uz[1] * s + ax[1] * h, o[2] + ux[2] * c + uz[2] * s + ax[2] * h]; }, n, prof.map((_, i) => i), mat,
      { panel, mirror, group: group + o.join(), inward: inward && !flat, away: flat ? [o[0] + ax[0] * (mid - (inward ? -1 : 1)), o[1] + ax[1] * (mid - (inward ? -1 : 1)), o[2] + ax[2] * (mid - (inward ? -1 : 1))] : null, radial: flat ? null : { o, ax } });
    return this;
  }

  finish(dy = -COM_H) {
    const n = this.parts.reduce((a, p) => a + p.pos.length / 3, 0), pos = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n * 4), weld = new Uint32Array(n), dec = new Float32Array(n * 3), ranges = []; const idx = [], map = new Map(); let o = 0, canon = 0;
    this.parts.forEach((P, pi) => {
      const c = P.pos.length / 3; ranges.push([o, o + c]); dec.set(P.dec, o * 3);
      for (let i = 0; i < c; i++) {
        const x = P.pos[i * 3], y = P.pos[i * 3 + 1], z = P.pos[i * 3 + 2], m = P.mat[i], k = o + i;
        pos[k * 3] = x; pos[k * 3 + 1] = y + dy; pos[k * 3 + 2] = z; col.set(m.c, k * 3); mat[k * 4] = m.p; mat[k * 4 + 1] = m.r; mat[k * 4 + 2] = m.m; mat[k * 4 + 3] = (m.e || 0) / 10;
        const key = P.key[i] + '|' + Math.round(x * 2500) + '|' + Math.round(y * 2500) + '|' + Math.round(z * 2500); let w = map.get(key); if (w === undefined) map.set(key, w = canon++); weld[k] = w;
      }
      for (const i of P.idx) idx.push(i + o); o += c;
    });
    // drop zero-area triangles
    const keep = []; for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3; const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]; if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-9) keep.push(idx[i], idx[i + 1], idx[i + 2]); }
    const t = { count: n, pos, col, mat, dec, weld, canon, ranges, index: n > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), nrm: new Float32Array(n * 3) };
    const A = new Float32Array(canon * 3), I = t.index;
    for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3; const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (let k = 0; k < 3; k++) { const w = weld[I[i + k]] * 3; A[w] += x; A[w + 1] += y; A[w + 2] += z; } }
    for (let i = 0; i < n; i++) { const w = weld[i] * 3, l = 1 / (Math.hypot(A[w], A[w + 1], A[w + 2]) || 1); t.nrm[i * 3] = A[w] * l; t.nrm[i * 3 + 1] = A[w + 1] * l; t.nrm[i * 3 + 2] = A[w + 2] * l; }
    return t;
  }
  toGeometry() { const t = this.finish(0), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(t.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(t.nrm, 3)); g.setAttribute('color', new THREE.BufferAttribute(t.col, 3)); g.setAttribute('aMat', new THREE.BufferAttribute(t.mat, 4)); g.setAttribute('aWear', new THREE.BufferAttribute(new Float32Array(t.count), 1)); g.setIndex(new THREE.BufferAttribute(t.index, 1)); return g; }
}

// ---------------------------------------------------------------- the body
const OWN = (k) => Object.assign(() => [0, 0, -k], { any: true });
export const OWN_SIDE = OWN(4);
const INNER = Object.assign(() => [0, 0, -9], { any: true });   // linings: dents push them further than the skin, so they never poke through
export function buildBody(style, quality) {
  const g = shapeOf(style), S = g.S, q = quality === 'low' ? 0.5 : quality === 'med' ? 0.8 : 1.15, low = quality === 'low', n = (k, min = 1) => Math.max(min, Math.round(k * q));
  const B = new Builder(), G = new Builder(), lamps = [];
  const span = (a, b, k) => Array.from({ length: k + 1 }, (_, i) => lerp(a, b, i / k));
  const GAP = 0.0055, DS = g.decal.sides.map, DB = g.decal.bonnet.map, DR = g.decal.roof?.map, DT = g.decal.boot.map;

  // ---- side skin
  const vrow = [...span(0, 0.72, n(9, 4)), ...span(0.72, 1, n(6, 2)).slice(1)], top = low ? [2] : [1.5, 2];
  const wing = (z0, z1, zc, fl) => { // fender or quarter with a wheel arch
    const Ra = g.Ra, cy = S.r + 0.005, cols = [];
    const push = (z, yb) => cols.push([z, yb]);
    const k0 = Math.max(1, Math.round((zc - Ra - z0) / 0.1 * q)), k1 = Math.max(1, Math.round((z1 - zc - Ra) / 0.1 * q));
    for (let i = 0; i <= k0; i++) push(lerp(z0, zc - Ra, i / k0), null);
    const na = n(18, 9); for (let i = 0; i <= na; i++) { const a = Math.PI * (1 - i / na); push(zc + Ra * Math.cos(a), cy + Ra * Math.sin(a)); }
    for (let i = 0; i <= k1; i++) push(lerp(zc + Ra, z1, i / k1), null);
    const yb = (c) => (c[1] === null ? g.yB(c[0]) : Math.max(c[1], g.yB(c[0])));
    B.patch((i, v) => g.side(cols[i][0], v, yb(cols[i])), cols.map((_, i) => i), [...vrow, ...top], M.paint, { mirror: true, group: 'skin', flange: fl, decal: DS });
    // arch lip and wheel well
    const ang = Array.from({ length: na + 1 }, (_, i) => Math.PI * (1 - i / na)), pt = (a) => [zc + Ra * Math.cos(a), cy + Ra * Math.sin(a)];
    const mould = !!g.mould;
    B.patch((i, k) => { const [z, y] = pt(ang[i]), x = g.X(z, y), r = Ra + [0, 0, mould ? 0.02 : 0, 0][k]; const zz = zc + (r - [0, 0, 0, 0.01][k]) * Math.cos(ang[i]), yy = cy + (r - [0, 0, 0, 0.01][k]) * Math.sin(ang[i]); return [x - [0, 0.0, 0.018, 0.045][k], yy, zz]; }, ang.map((_, i) => i), [0, 2, 3], M.paintDark, { mirror: true, group: 'lip', away: [g.W(zc) + 1, 9, zc], inward: false });
    if (g.flare) { // dark or body colour flare around the arch
      const [w, h] = g.flare;
      const ring = (i, r) => { const e = i < 0 || i > na, an = ang[clamp(i, 0, na)], z = zc + r * Math.cos(an); return [z, e ? g.yB(z) + (mould ? 0.0 : 0.012) : cy + r * Math.sin(an)]; };
      B.patch((i, k) => { const [z, y] = ring(i, Ra - 0.004 + w * k / 3); return [g.X(z, y) + h * [1, 1.05, 0.8, -0.1][k], y, z]; }, Array.from({ length: na + 3 }, (_, i) => i - 1), [0, 1, 2, 3], mould ? M.black : M.paint, { mirror: true, group: 'flare' });
      if (mould) B.patch((i, k) => { const r = Ra - 0.004, z = zc + r * Math.cos(ang[i]), y = cy + r * Math.sin(ang[i]); return [g.X(z, y) + h - k * 0.09, y, z]; }, ang.map((_, i) => i), [0, 1], M.black, { mirror: true, group: 'flare2', away: [0.9, 5, zc] });
    }
    const xi = S.track / 2 - S.tw / 2 - 0.10;
    B.patch((a, k) => { const r = Ra + 0.004, an = a * Math.PI * 1.04 - 0.063, y = cy + r * Math.sin(an), z = zc + r * Math.cos(an); return [lerp(g.X(z, y) - 0.03, xi, k), y, z]; }, n(12, 6), [0, 1], M.void, { mirror: true, group: 'well', away: [0.6, cy, zc], inward: true });
    B.patch((a, k) => [xi, cy - 0.02 + (Ra + 0.004) * k * Math.sin(a * Math.PI), zc + (Ra + 0.004) * k * Math.cos(a * Math.PI)], n(12, 6), [0, 1], M.void, { mirror: true, group: 'wellend', away: [0, cy, zc] });
  };
  const [d0, d1] = g.door;
  wing(g.zFs, d0 - GAP, g.zf, 'lr'); wing(d1 + GAP, g.zRs, g.zr, 'lr');
  // rocker under the door, and the door itself
  const sillV = 0.17;
  B.patch((z, v) => g.side(z, v), span(d0 - GAP, d1 + GAP, n(8, 3)), [0, sillV * 0.5, sillV], M.paint, { mirror: true, group: 'skin', flange: 't', decal: DS });
  B.patch((z, k) => { const p = g.side(z, 0); return [p[0] - [-0.016, -0.022, 0.02][k], p[1] + [0.055, -0.005, -0.035][k], z]; }, span(g.zf + g.Ra + 0.01, g.zr - g.Ra - 0.01, n(8, 3)), [0, 1, 2], M.black, { mirror: true, group: 'skirt' });
  const doorRows = [sillV + 0.012, ...vrow.filter((v) => v > sillV + 0.05), ...top];
  B.patch((z, v) => g.side(z, v), span(d0 + GAP, d1 - GAP, n(12, 5)), doorRows, M.paint, { mirror: true, panel: 5, group: 'skin', flange: 'lrb', decal: DS });
  { // handle, inner door skin, side repeaters
    const hz = d1 - 0.17, hv = 0.60, p = g.side(hz, hv);
    if (!low) B.box(p[0] + 0.012, p[1], hz, 0.012, 0.011, 0.07, M[g.handle], { mirror: true, panel: 5 });
    B.patch((z, v) => { const s = g.side(z, v); return [s[0] - 0.07, s[1] - 0.01, z]; }, span(d0 + 0.02, d1 - 0.02, 2), [sillV, 0.45, 0.9], M.cloth, { mirror: true, panel: 5, group: 'dinner', decal: INNER, inward: true });
  }
  { const p = g.side(g.zf - g.Ra - 0.07, 0.5); if (!low) B.box(p[0] - 0.002, p[1], p[2], 0.006, 0.016, 0.035, M.amber, { mirror: true }); const r = g.side(g.zr + g.Ra + 0.08, 0.45); if (!low) B.box(r[0] - 0.002, r[1], r[2], 0.006, 0.016, 0.035, M.tail, { mirror: true }); }

  // ---- bonnet, corner caps, deck
  const cwx = Math.min(g.bF, g.W(g.zA) - g.rr - 0.035);
  const cowl = (x) => g.zA - 0.075 + g.cA * (x / g.bF) ** 2;
  const dome = (x, z) => { const t = sm((z - g.zNose - 0.15) / 0.5) * sm((g.zA - 0.05 - z) / 0.3), ax = Math.abs(x); return g.dome < 0 ? 0 : (g.dome === 3 ? 0.030 * (1 - sm((ax - 0.24) / 0.07)) : g.dome === 2 ? 0.022 * (1 - sm((ax - 0.42) / 0.08)) : 0.014 * sm((ax - 0.30) / 0.10) * (1 - sm((ax - 0.50) / 0.14))) * t; };
  const xs = [...new Set([...span(-1, 1, n(14, 6)), ...(low ? [] : [-0.49, -0.42, -0.34, 0.34, 0.42, 0.49])])].sort((a, b) => a - b), bwg = g.bw - GAP * 1.6;
  const hood = (a, b) => { const x = a * bwg, z = lerp(g.front.edge(x) + GAP * 1.8, cowl(x), b); return [x, g.topY(x, z) + dome(x, z), z]; };
  B.patch(hood, xs, n(11, 5), M.paint, { panel: 2, group: 'hood', flange: 'lrbt', decal: DB });
  const cap = (F, zs, panel) => B.patch((x, b) => { const z = lerp(F.edge(x), zs, b); return [x, g.topY(x, z), z]; }, span(g.bw, g.side(zs, 1)[0], n(4, 2)), n(3, 1), M.paint, { mirror: true, group: 'skin', flange: 'l' });
  cap(g.front, g.zFs);
  B.patch((a, k) => { const x = a * cwx, z = lerp(cowl(x) + 0.012, g.zA + g.cA * (x / g.bF) ** 2 + 0.03, k); return [x, g.topY(x, z) - 0.02, z]; }, n(10, 4), [0, 1], M.black, { group: 'cowl', away: [0, 0, g.zA] });
  B.patch((a, k) => { const x = (a * 2 - 1) * cwx, z = lerp(cowl(x) + 0.012, g.zA + g.cA * (x / g.bF) ** 2 + 0.03, k); return [x, g.topY(x, z) - 0.022, z]; }, n(12, 6), [0, 1], M.black, { group: 'cowl', away: [0, 0, g.zA] });
  // engine bay seen when the bonnet has gone
  B.patch((a, b) => { const x = (a * 2 - 1) * (g.bw + 0.04), z = lerp(g.zNose + 0.22, g.zA - 0.02, b); return [x, g.topY(x, z) - 0.13, z]; }, 4, 3, M.void, { group: 'bay', away: [0, 0, -1] });
  { // engine and boxes, kept clear of the closed bonnet over their whole footprint
    const under = (x, hx, z, hz) => Math.min(...[-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => g.topY(x + a * hx, z + b * hz))) , g.topY(0, z) ) - 0.03, snub = g.zf + 0.32 > g.zA + 0.05, L = snub ? 0.12 : 0.26, z = snub ? g.zA - 0.10 : g.zf + 0.06, y = under(0, 0.24, z, L);
    B.box(0, y - 0.115, z, 0.24, 0.07, L, M.steel); if (!low) { const bx = Math.min(0.45, g.bw - 0.17); B.box(0, y - 0.025, z, 0.15, 0.022, L - 0.05, M.metal); B.box(bx, under(bx, 0.1, z - 0.1, 0.13) - 0.065, z - 0.1, 0.10, 0.06, 0.13, M.black); B.box(-bx, under(-bx, 0.09, z + 0.08, 0.09) - 0.055, z + 0.08, 0.09, 0.05, 0.09, M.metal); }
  }

  if (!g.bed) {
    cap(g.rear, g.zRs);
    const dz0 = (x) => g.zD + 0.035 - g.cD * (x / g.bR) ** 2, dz = (x) => (g.zDeck ?? dz0(x)), lip = g.lip;
    if (g.zDeck) B.patch((a, b) => { const x = a * (g.bw - 0.002), z = lerp(dz0(x) - 0.03, g.zDeck - GAP, b); return [x, g.topY(x, z), z]; }, span(-1, 1, n(12, 5)), n(4, 2), M.paint, { group: 'skin', flange: 't', away: [0, 0, 0.9], decal: DT });
    const deck = (a, b) => { const x = a * bwg, e = g.rear.edge(x) - GAP * 1.2, z = lerp(Math.min(dz(x), e - 0.04), e, b); return [x, g.topY(x, z) + lip * sm((b - 0.35) / 0.65) * (1 - sm((Math.abs(a) - 0.72) / 0.28)), z]; };
    B._deckS = (x, b) => { const p = deck(x / bwg, b); return [p[0], p[1] + 0.006, p[2]]; };
    B.patch(deck, span(-1, 1, n(12, 5)), n(6, 3), M.paint, { panel: 3, group: 'deck', flange: 'lrbt', decal: g.decal.boot.tail ? null : DT });
    if (lip) B.patch((a, k) => { const x = a * bwg, p = deck(a, 1); return [x, p[1] - k * (lip * (1 - sm((Math.abs(a) - 0.72) / 0.28)) + 0.012), p[2] + 0.004 - k * 0.012]; }, span(-1, 1, n(12, 5)), [0, 1], M.paint, { panel: 3, group: 'deckedge', away: [0, 0.8, 1] });
    B.patch((a, b) => { const x = (a * 2 - 1) * (g.bw + 0.03), z = lerp(g.zD - 0.02, g.zTail - 0.2, b); return [x, g.topY(x, z) - 0.10, z]; }, 3, 1, M.void, { group: 'trunk', away: [0, 0, 1] });
  }

  // ---- greenhouse: painted frame, glass set just inside it
  const T0 = 0.05, T1 = 0.93, wins = g.win;
  const fl = (s, t) => g.flank(s, t);
  const quad = (fn, [s0b, s0t, s1b, s1t], ta, tb) => (u, k) => { const t = lerp(ta, tb, k); return fn(lerp(lerp(s0b, s0t, t), lerp(s1b, s1t, t), u), t); };
  const kt = n(7, 3);
  let prev = [0, 0];
  const strips = []; for (const w of wins) { strips.push([prev[0], prev[1], w[0], w[1]]); prev = [w[2], w[3]]; } strips.push([prev[0], prev[1], 1, 1]);
  if (!g.open) {
  strips.forEach((s, i) => B.patch(quad(fl, s, T0, T1), i === strips.length - 1 ? n(g.bbox ? 14 : 5, 2) : i === 0 ? 1 : 2, kt, i > 0 && i < strips.length - 1 ? M.gloss : M.paint, { mirror: true, group: 'cab', flange: 'lr', depth: 0.02, decal: g.bbox && i === strips.length - 1 ? DS : null }));
  B.patch((s, t) => fl(s, t), n(16, 7), [T1, 1], M.paint, { mirror: true, group: 'cab', flange: 'b', depth: 0.02 }); B.patch((s, t) => fl(s, t), n(14, 6), [0, T0], M[g.belt], { mirror: true, group: 'belt' });
  }
  const inset = (fn, d) => (a, t) => { const p = fn(a, t), c = [0, 0.75, clamp(p[2], g.zA + 0.7, g.zD - 0.6)]; const l = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]); return p.map((v, i) => v - (v - c[i]) / l * d); };
  const pane = (fn, nu, nv, mat, opt, mirror) => { const p5 = G.parts[opt.panel === 5 ? 5 : PANELS.length], a5 = p5.pos.length / 3; const p4 = G.parts[opt.panel === 5 ? 4 : PANELS.length], a4 = p4.pos.length / 3; G.patch(fn, nu, nv, mat, { ...opt, mirror });
    const per = (p, a, b) => { let c = [0, 0, 0]; for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) c[k] += p.pos[i * 3 + k] / (b - a); return { p, a, b, c }; };
    if (!mirror) G.panes.push(per(p5, a5, p5.pos.length / 3)); else if (p5 === p4) { const m = (a5 + p5.pos.length / 3) / 2; G.panes.push(per(p5, a5, m), per(p5, m, p5.pos.length / 3)); } else G.panes.push(per(p5, a5, p5.pos.length / 3), per(p4, a4, p4.pos.length / 3)); };
  wins.forEach((w, i) => pane(quad(inset(fl, 0.008), w, T0, T1), n(5, 2), kt, i ? M.tint : M.glass, { panel: i === 0 ? 5 : -1, group: 'w' + i }, true));
  const frame = (fn, e) => { // windscreen and rear glass: thin painted posts, black ceramic border, glass
    const post = 0.955; B.patch((a, t) => fn(a, t), [post, 1], kt, M.paint, { mirror: true, group: 'cab', flange: 'l', depth: 0.02 });
    B.patch((a, t) => fn(a, t), span(-post, post, n(12, 5)), [0.955, 1], M.paint, { group: 'cab', flange: 'b', depth: 0.02, decal: g.open ? null : DR });
    B.patch((a, t) => inset(fn, 0.004)(a, t), span(-post, post, n(12, 5)), [0, 0.055], M.gloss, { group: 'frit' + e }); B.patch((a, t) => inset(fn, 0.004)(a, t), [post - 0.035, post], kt, M.gloss, { mirror: true, group: 'frit' + e });
    pane((a, t) => inset(fn, 0.008)(a, t), span(-post, post, n(12, 5)), span(0.0, 0.955, kt), e < 0 ? M.glass : M.tint, { group: 'g' + e }, false);
  };
  frame(g.screen, -1);
  if (g.open) { // the windscreen frame is seen from behind too
    B.patch((a, t) => { const p = g.screen(a, t); return [p[0] - 0.006, p[1] - 0.004, p[2] + 0.02]; }, [0.945, 1], kt, M.gloss, { mirror: true, group: 'sfi', inward: true }); B.patch((a, t) => { const p = g.screen(a, t); return [p[0], p[1] - 0.008, p[2] + 0.02]; }, span(-1, 1, n(12, 5)), [0.945, 1], M.gloss, { group: 'sfi', inward: true });
    B.patch((a, k) => { const p = g.screen(a, 1); return [p[0] - Math.sign(a) * 0.003 * k, p[1] - 0.006 * k, p[2] + 0.02 * k]; }, span(-1, 1, n(12, 5)), [0, 1], M.gloss, { group: 'sft', away: [0, 0, -0.5] });
  } else {
  frame(g.back, 1); if (g.postR) for (const inw of [false, true]) B.patch((a, t) => { const p = g.back(a, t); return [p[0], p[1], p[2] + (inw ? -0.02 : 0.004)]; }, [-0.05, 0.05], [0, 1], M.paint, { group: 'postr' + inw, inward: inw });
  B.patch(g.roof, [-1, -0.97, -0.9, -0.8, ...span(-0.6, 0.6, n(5, 2)), 0.8, 0.9, 0.97, 1], [0, 0.03, 0.10, ...span(0.25, 0.75, n(3, 1)), 0.9, 0.97, 1], M.paint, { group: 'cab', away: [0, 0, 0.3], decal: DR });
  B.patch((a, s) => { const p = g.roof(a, s); return [p[0] * 0.96, p[1] - 0.055, p[2]]; }, [-1, 0, 1], [0.03, 0.97], M.cloth, { group: 'liner', away: [0, 0, 0.3], inward: true });
  }
  // rear and sliding door shut lines
  for (const z of g.lines) { B.patch((v, k) => { const p = g.side(z + (k - 0.5) * 0.013, v); return [p[0] + 0.0018, p[1] + (v > 1 ? 0.002 : 0), p[2]]; }, [sillV, ...vrow.filter((v) => v > sillV), 1.6, 2], [0, 1], M.void, { mirror: true, group: 'dl' + z }); if (!low && style === 7) { const p = g.side(z - 0.16, 0.60); B.box(p[0] + 0.012, p[1], z - 0.16, 0.012, 0.011, 0.07, M[g.handle], { mirror: true }); } }
  for (const a of g.fline || []) B.patch((t, k) => { const p = g.flank(a + (k - 0.5) * 0.003, t); return [p[0] + 0.0025, p[1], p[2]]; }, kt, [0, 1], M.void, { mirror: true, group: 'fl' + a });

  // ---- nose and tail: the fascia is tiled into cells (paint, grille, lamps, bumper)
  const cell = (F, e) => (type, a0, a1, v0, v1, o = {}) => {
    const mirror = a0 > 0 || o.mirror, nu = Math.max(1, Math.round((a1 - a0) * 9 * q * (o.fine || 1))), vs = [v0, ...vrow.filter((v) => v > v0 + 0.02 && v < v1 - 0.02), v1], s0 = o.s0 || 0, s1 = o.s1 || 0; // slants: shift of a0/a1 at the top
    const amap = (u, v) => { const k = (v - v0) / (v1 - v0); return lerp(a0 + s0 * k, a1 + s1 * k, u); }, panel = o.panel ?? -1, grp = o.panel === undefined ? 'skin' : 'bump' + e;
    if (type === 'paint') return B.patch((u, v) => F(amap(u, v), v), nu, vs, o.mat || M.paint, { mirror, panel, group: grp, flange: o.fl, decal: o.mat ? null : e < 0 ? g.decal.bonnet.end : g.decal.boot.end || DT });
    const d = o.d ?? 0.05, inn = (u, v, dd) => F(amap(u, v), v, -dd);
    B.patch((u, v) => inn(u, v, d), nu, [v0, (v0 + v1) / 2, v1], o.back || M.void, { mirror, panel, group: 'rec' + v0 + a0 + e });
    for (const [fu, fv] of [[(k) => k, () => v0], [(k) => k, () => v1], [() => 0, (k) => lerp(v0, v1, k)], [() => 1, (k) => lerp(v0, v1, k)]]) { // recess walls
      const c = inn(0.5, (v0 + v1) / 2, d / 2); B.patch((k, w) => inn(fu(k), fv(k), w * d), fu(0) === fu(1) ? 2 : nu, [0, 1], o.wall || M.gloss, { mirror, panel, group: 'wall' + v0 + a0 + fu(0) + fu(1) + fv(0) + e, away: c, inward: true });
    }
    if (type === 'grille' && !low) { // horizontal slats
      const rows = o.rows || 5; for (let i = 1; i < rows; i++) { const v = lerp(v0, v1, i / rows), h = (v1 - v0) / rows * 0.16; B.patch((u, k) => inn(u, v + (k - 0.5) * 2 * h, d * (0.35 + 0.25 * Math.abs(k - 0.5) * 2)), nu, [0, 0.5, 1], o.slat || M.black, { mirror, panel, group: 'slat' + i + v0 + e }); }
      for (let i = 1; i < (o.cols || 0); i++) { const u0 = i / o.cols; B.patch((k, v) => inn(u0 + (k - 0.5) * 0.02, v, d * 0.5), [0, 1], [v0, v1], o.slat || M.black, { mirror, panel, group: 'sl' + i + e }); }
    }
    if (type === 'lamp') G.patch((u, v) => inn(u, v, 0.004), nu, vs, M.lens, { mirror, group: 'lens' + e });
    return B;
  };
  const strip = (F, a0, a1, v0, v1, d, mat, o = {}) => B.patch((a, v) => F(a, v, -d), span(a0, a1, Math.max(1, Math.round((a1 - a0) * 10 * q))), [v0, v1], mat, { mirror: a0 > 0, group: 'st' + v0 + a0, ...o });
  const eye = (F, a, v, r, d, e, mat, ringMat, k) => { // round lamp unit facing along the car
    const p = F(a, v, -d); p[2] += 0; B.lathe([p[0], p[1], p[2]], 'z', [[0, e * 0.012], [r * 0.6, e * 0.010], [r * 0.82, 0]], low ? 8 : 14, mat, { mirror: true, group: 'eye' + v, inward: e < 0 });
    B.lathe([p[0], p[1], p[2]], 'z', [[r * 0.82, 0], [r, e * 0.022], [r * 1.05, 0]], low ? 8 : 14, ringMat, { mirror: true, group: 'ring' + v });
    if (k !== undefined) for (const s of [1, -1]) lamps.push({ p: [s * p[0], p[1] - COM_H, p[2] + e * 0.05], d: [0, 0, e], k });
  };
  const lampAt = (F, a, v, e, k) => { const p = F(a, v, 0.01); for (const s of a ? [1, -1] : [1]) lamps.push({ p: [s * p[0], p[1] - COM_H, p[2]], d: [s * Math.sin(a * 1.2) * 0.4, 0, e], k }); };
  const f = cell(g.front, -1), r = cell(g.rear, 1), F = g.front, R = g.rear, FB = { panel: 0 }, RB = { panel: 1 };
  const plate = (Fn, v, e, panel) => { if (style === 9 && e > 0) { v = 0.33; panel = 1; }   // leaves the little hatch free for a sticker
     const p = Fn(0, v, 0.006); B.box(0, p[1], p[2], 0.24, 0.055, 0.008, M.plate, { panel }); if (!low) { B.box(0, p[1], p[2] + e * 0.004, 0.19, 0.022, 0.006, M.black, { panel }); } };
  const pipe = (x, y, z, rad, mat = M.chrome) => { B.lathe([x, y, z - 0.10], 'z', [[rad, 0], [rad, 0.13], [rad * 0.84, 0.13]], low ? 8 : 14, mat, { group: 'pipe' }); B.lathe([x, y, z - 0.02], 'z', [[0, 0], [rad * 0.86, 0]], low ? 8 : 14, M.heat, { group: 'pipein' }); };

  if (style === 0) { // Coupe
    const a = 0.40, vb = 0.50, vt = 0.80;
    f('grille', -0.34, 0.34, 0.10, 0.36, { ...FB, s0: 0.05, s1: -0.05, rows: 5, d: 0.07 }); f('grille', 0.46, 0.72, 0.10, 0.34, { ...FB, s0: 0.05, s1: 0.03, rows: 3, d: 0.06 });
    f('paint', 0.34, 0.46, 0.10, 0.36, { ...FB, s0: -0.05, s1: 0.05 }); f('paint', 0.72, 1, 0.10, 0.36, { ...FB, s0: 0.03, fl: 'r' }); f('paint', -1, 1, 0, 0.10, { ...FB, mat: M.black }); f('paint', -1, 1, 0.36, vb - 0.008, { ...FB, fl: 't' });
    f('paint', -a, a, vb, vt, {}); f('lamp', a, 0.80, vb + 0.05, vt, { s0: 0.03, s1: 0.06, d: 0.06, back: M.gloss, fine: 1.4 }); f('paint', a, 0.80, vb, vb + 0.05); f('paint', 0.80, 1, vb, vt, { s0: 0.06 }); f('paint', -1, 1, vt, 1);
    strip(F, a + 0.05, 0.80, vt - 0.055, vt - 0.025, 0.02, M.head); if (!low) strip(F, 0.76, 0.80, vb + 0.08, vt - 0.055, 0.02, M.head); eye(F, 0.52, 0.66, 0.040, 0.03, -1, M.head, M.bowl, 0); if (!low) eye(F, 0.66, 0.665, 0.036, 0.03, -1, M.head, M.bowl);
    r('paint', -1, 1, 0, 0.20, { ...RB, mat: M.black }); r('paint', -1, 1, 0.20, 0.50 - 0.008, { ...RB, fl: 'tlr' });
    r('paint', -1, 1, 0.50, 0.60); r('lamp', -0.86, 0.86, 0.60, 0.76, { d: 0.03, back: M.tailDark, fine: 1.2 }); r('paint', 0.86, 1, 0.60, 0.76); r('paint', -1, 1, 0.76, 1);
    strip(R, 0.30, 0.84, 0.66, 0.70, 0.008, M.tail); strip(R, -0.30, 0.30, 0.67, 0.69, 0.008, M.tail); strip(R, 0.52, 0.80, 0.615, 0.65, 0.012, M.brake); strip(R, 0.38, 0.48, 0.615, 0.65, 0.012, M.rev); lampAt(R, 0.62, 0.68, 1, 1); lampAt(R, 0.43, 0.63, 1, 2);
    plate(R, 0.36, 1, 1); for (let i = -2; i <= 2; i++) B.box(i * 0.17, 0.235, g.zTail - 0.17, 0.008, 0.055, 0.14, M.black, { panel: 1 });
  } else if (style === 1) { // Hatch
    const vb = 0.46, vt = 0.82;
    f('paint', -1, 1, 0, 0.09, { ...FB, mat: M.black }); f('grille', -0.62, 0.62, 0.09, 0.30, { ...FB, s0: 0.05, s1: -0.05, rows: 4, d: 0.06, cols: 7 }); f('paint', 0.62, 1, 0.09, 0.30, { ...FB, s0: -0.05, fl: 'r' }); f('paint', -1, 1, 0.30, vb - 0.008, { ...FB, fl: 't' });
    f('grille', -0.36, 0.36, vb + 0.03, 0.70, { rows: 4, d: 0.045, back: M.gloss }); f('paint', -0.36, 0.36, vb, vb + 0.03); f('paint', -0.36, 0.36, 0.70, vt); f('paint', 0.36, 0.41, vb, vt);
    f('lamp', 0.41, 0.80, vb + 0.03, vt, { d: 0.07, back: M.gloss, s1: 0.03, fine: 1.4 }); f('paint', 0.41, 0.80, vb, vb + 0.03); f('paint', 0.80, 1, vb, vt, { s0: 0.03 }); f('paint', -1, 1, vt, 1);
    eye(F, 0.55, 0.64, 0.068, 0.035, -1, M.head, M.chrome, 0); strip(F, 0.44, 0.80, vb + 0.045, vb + 0.075, 0.02, M.head); if (!low) strip(F, 0.70, 0.78, 0.58, 0.72, 0.03, M.amber); strip(F, -0.40, 0.40, 0.70, 0.72, -0.006, M.chrome);
    r('paint', -1, 1, 0, 0.18, { ...RB, mat: M.black }); r('paint', -1, 1, 0.18, 0.44 - 0.008, { ...RB, fl: 'tlr' });
    r('paint', -0.52, 0.52, 0.44, 1); r('lamp', 0.52, 0.90, 0.48, 0.86, { d: 0.03, back: M.tailDark, fine: 1.4 }); r('paint', 0.52, 0.90, 0.44, 0.48); r('paint', 0.90, 1, 0.44, 0.86); r('paint', 0.52, 1, 0.86, 1);
    for (const [v0, v1, m] of [[0.51, 0.56, M.tail], [0.60, 0.70, M.brake], [0.745, 0.80, M.tail]]) strip(R, 0.56, 0.86, v0, v1, 0.010, m); strip(R, 0.56, 0.68, 0.575, 0.595, 0.012, M.rev); lampAt(R, 0.70, 0.65, 1, 1); lampAt(R, 0.6, 0.58, 1, 2); plate(R, 0.31, 1, 1);
    B.patch((a, k) => { const p = g.roof(a * 0.93, 1), e = [0, 0.5, 1, 1, 0][k]; return [p[0], p[1] + 0.016 - e * 0.012 - (k > 2 ? 0.03 : 0), p[2] - 0.10 + 0.24 * e]; }, span(-1, 1, n(8, 4)), [0, 1, 2, 3, 4], M.paint, { group: 'spoil', decal: DR }); strip(R, -0.001, 0.001, 0.9, 0.91, 0, M.black); B.box(0, g.roof(0, 1)[1] - 0.012, g.roof(0, 1)[2] + 0.135, 0.17, 0.007, 0.008, M.brake);
  } else if (style === 2) { // Pickup
    const vb = 0.30, vt = 0.80;
    f('paint', -1, 1, 0, 0.08, { ...FB, mat: M.black }); f('paint', -0.62, 0.62, 0.08, vb - 0.008, { ...FB, mat: M.black, fl: 't' }); f('paint', 0.62, 1, 0.08, vb - 0.008, { ...FB, fl: 'tr' });
    f('grille', -0.50, 0.50, vb + 0.02, 0.72, { rows: 4, d: 0.07, slat: M.gloss, cols: 9 }); f('paint', -0.50, 0.50, vb, vb + 0.02, { mat: M.gloss }); f('paint', -0.50, 0.50, 0.72, vt, { mat: M.paint }); f('paint', 0.50, 0.53, vb, vt, { mat: M.gloss });
    f('lamp', 0.53, 0.86, vb + 0.10, 0.70, { d: 0.05, back: M.gloss, fine: 1.4 }); f('paint', 0.53, 0.86, vb, vb + 0.10); f('paint', 0.53, 0.86, 0.70, vt); f('paint', 0.86, 1, vb, vt); f('paint', -1, 1, vt, 1);
    strip(F, 0.55, 0.84, 0.655, 0.685, 0.012, M.head); strip(F, 0.55, 0.84, 0.415, 0.445, 0.012, M.head); eye(F, 0.60, 0.55, 0.055, 0.025, -1, M.head, M.bowl, 0); eye(F, 0.72, 0.55, 0.050, 0.03, -1, M.head, M.bowl); strip(F, -0.50, 0.50, 0.505, 0.535, 0.02, M.black);
    for (const s of [1, -1]) B.lathe([s * 0.5, F(0.3, 0.2, 0.03)[1], F(0.3, 0.2, 0.03)[2]], 'z', [[0, -0.006], [0.04, -0.004], [0.052, 0.006]], 10, M.head, { panel: 0, group: 'fog', inward: true });
    r('paint', -1, 1, 0, 0.09, { ...RB, mat: M.black }); r('paint', -1, 1, 0.09, 0.28, { ...RB, mat: M.chrome, fl: 'tlr' });
    const tb = 0.70; r('paint', -tb, tb, 0.30, 0.995, { panel: 3, fl: 'lrbt' }); r('lamp', tb + 0.015, 0.93, 0.44, 0.93, { d: 0.03, back: M.tailDark, fine: 1.4 }); r('paint', tb + 0.015, 0.93, 0.30, 0.44); r('paint', tb + 0.015, 0.93, 0.93, 1); r('paint', 0.93, 1, 0.30, 1);
    for (const [v0, v1, m] of [[0.47, 0.54, M.rev], [0.56, 0.72, M.brake], [0.74, 0.90, M.tail]]) strip(R, tb + 0.04, 0.91, v0, v1, 0.010, m); lampAt(R, 0.8, 0.66, 1, 1); lampAt(R, 0.8, 0.5, 1, 2);
    if (!low) { const p = R(0, 0.86, 0.012); B.box(0, p[1], p[2], 0.10, 0.018, 0.012, M.black, { panel: 3 }); } strip(R, -0.44, 0.44, 0.62, 0.70, -0.004, M.paintDark, { panel: 3, decal: DT }); plate(R, 0.18, 1, 1);
    // bed: rails, walls, floor, roll bar
    const [b0, b1, fy] = g.bed, bx = (z) => g.innerX(z), topz = (z) => g.topY(bx(z), z);
    B.patch((z, k) => [bx(z), lerp(topz(z), fy, k), z], span(b0, b1 + 0.03, n(4, 2)), [0, 1], M.black, { mirror: true, group: 'bedw', decal: INNER, inward: true }); B.patch((x, z) => [x, fy, z], [-0.85, 0.85], [b0, b1 + 0.05], M.black, { group: 'bedf', away: [0, 0, 1.6] });
    B.patch((x, y) => [x, y, b0], [-0.83, 0.83], [fy, 1.13], M.paintDark, { group: 'bedh', away: [0, 0.9, b0 - 1] }); B.patch((x, y) => [x, y, b1 + 0.02], span(-0.8, 0.8, n(8, 5)), span(fy, 1.10, n(3, 2)), M.black, { panel: 3, group: 'bedt', decal: INNER, away: [0, 0.9, 5] });
    B.patch((x, z) => [x, g.topY(x, z), z], [-0.82, 0, 0.82], [g.zD - 0.03, b0], M.paint, { group: 'bedc', away: [0, 0, 0.8] });
    if (!low) for (let i = -3; i <= 3; i++) B.box(i * 0.2, fy + 0.008, (b0 + b1) / 2, 0.035, 0.008, (b1 - b0) / 2 - 0.02, M.steel);
    const bar = [[0.76, 1.12], [0.72, 1.40], [0.60, 1.62], [0, 1.655]]; B.patch((u, a) => { const k = u * 3, i = Math.min(2, Math.floor(k)), t = sm(k - i), x = lerp(bar[i][0], bar[i + 1][0], t), y = lerp(bar[i][1], bar[i + 1][1], t), an = a * Math.PI * 2; const nx = i === 2 ? 0 : i === 1 ? 0.7 : 1, ny = i === 2 ? 1 : i === 1 ? 0.7 : 0.1; return [x + nx * Math.cos(an) * 0.034, y + ny * Math.cos(an) * 0.034, 1.08 + Math.sin(an) * 0.034]; }, n(12, 6), low ? 5 : 8, M.black, { mirror: true, group: 'roll', away: [0.55, 1.36, 1.08] });
    B.box(0, 1.70, 1.05, 0.46, 0.028, 0.03, M.black); B.box(0, 1.70, 1.018, 0.43, 0.018, 0.006, M.head);
  } else if (style === 3) { // Muscle
    const vb = 0.40, vt = 0.82;
    f('paint', -1, 1, 0, 0.10, { ...FB, mat: M.black }); f('grille', -0.45, 0.45, 0.12, 0.28, { ...FB, rows: 3, d: 0.06 }); f('paint', -0.45, 0.45, 0.10, 0.12, FB); f('paint', 0.45, 1, 0.10, 0.28, { ...FB, fl: 'r' }); f('paint', -1, 1, 0.28, vb - 0.008, { ...FB, fl: 't' });
    f('grille', -0.80, 0.80, vb + 0.03, 0.76, { rows: 5, d: 0.085, back: M.void, slat: M.steel, cols: 0 }); f('paint', -0.80, 0.80, vb, vb + 0.03, { mat: M.chrome }); f('paint', -0.80, 0.80, 0.76, vt); f('paint', 0.80, 1, vb, vt); f('paint', -1, 1, vt, 1);
    eye(F, 0.49, 0.595, 0.080, 0.012, -1, M.head, M.chrome, 0); eye(F, 0.275, 0.595, 0.070, 0.016, -1, M.head, M.bowl); strip(F, 0.83, 0.94, 0.20, 0.25, -0.003, M.amber, { panel: 0 });
    r('paint', -1, 1, 0, 0.18, { ...RB, mat: M.black }); r('paint', -1, 1, 0.18, 0.44 - 0.008, { ...RB, fl: 'tlr' });
    r('paint', -1, 1, 0.44, 0.50); r('lamp', -0.88, 0.88, 0.50, 0.77, { d: 0.04, back: M.gloss, fine: 1.2 }); r('paint', 0.88, 1, 0.50, 0.77); r('paint', -1, 1, 0.77, 1);
    for (const [a0, a1, m] of [[0.42, 0.52, M.tail], [0.56, 0.66, M.brake], [0.70, 0.82, M.tail]]) strip(R, a0, a1, 0.53, 0.74, 0.012, m); strip(R, 0.33, 0.39, 0.53, 0.60, 0.014, M.rev); lampAt(R, 0.61, 0.63, 1, 1); lampAt(R, 0.36, 0.56, 1, 2); { const p = R(0, 0.635, 0); B.lathe([0, p[1], p[2] - 0.02], 'z', [[0, 0.012], [0.05, 0.01], [0.06, -0.005]], 14, M.chrome, { group: 'badge' }); }
    plate(R, 0.32, 1, 1);
    // bonnet scoop and twin stripes
    const sc = (a, b) => { const x = a * 0.17, z = lerp(-1.52, -1.02, b), y = g.topY(x, z) + dome(x, z); return [x * lerp(1, 1.12, b), y + 0.055 * sm((1 - b) / 0.85) * (1 - Math.abs(a) ** 5) + 0.002, z]; };
    B.patch(sc, span(-1, 1, n(8, 4)), n(5, 2), M.paint, { panel: 2, group: 'scoop', decal: DB }); B.patch((a, k) => { const p = sc(a, 0); return [p[0] * 0.93, lerp(g.topY(0, -1.52) + 0.028, p[1] - 0.006, k), p[2] + 0.006]; }, span(-1, 1, 6), [0, 1], M.void, { panel: 2, group: 'scin', away: [0, 0.9, 0] });
    const off = 0.007, own = (k) => OWN(k);   // factory stripes step aside for a sticker on the same panel
    for (const s of [1, -1]) {
      const x0 = s * 0.055, x1 = s * 0.235, two = low ? [0, 1] : [0, 0.33, 0.66, 1];
      B.patch((u, b) => { const a = lerp(x0, x1, u) / bwg, p = hood(a, b); return [p[0], p[1] + off, p[2]]; }, two, n(11, 5), M.stripe, { panel: 2, group: 'str', decal: own(1) }); if (!low) B.patch((u, b) => { const a = lerp(x0, x1, u) / 0.17, p = sc(clamp(a, -0.98, 0.98), b); return [p[0], p[1] + off, p[2]]; }, two, n(5, 2), M.stripe, { panel: 2, group: 'str2', decal: own(1) });
      B.patch((u, b) => { const p = g.roof(lerp(x0, x1, u) / g.rF, b); return [p[0], p[1] + off, p[2]]; }, [0, 1], [0, 0.03, 0.10, 0.3, 0.6, 0.9, 0.97, 1], M.stripe, { group: 'str', decal: own(2) }); B.patch((u, b) => { const p = B._deckS(lerp(x0, x1, u), b); return p; }, [0, 1], n(6, 3), M.stripe, { panel: 3, group: 'str', decal: own(3) });
    }
  }
  if (FACES[style]) FACES[style]({ B, G, g, S, F, R, f, r, FB, RB, strip, eye, lampAt, plate, pipe, n, low, span, sm, lerp, clamp, hood, bwg, M, kt, C, lamps, DB, DR, DS });
  // exhausts, bumper beams, floor
  for (const p of g.exhausts) pipe(p[0], p[1] + COM_H, p[2], g.pipe);
  B.box(0, 0.46 + g.beam, g.zNose + 0.24, g.W(g.zNose) - 0.24, 0.05, 0.035, M.steel); B.box(0, 0.46 + g.beam, g.zTail - 0.22, g.W(g.zTail) - 0.24, 0.05, 0.035, M.steel);
  B.patch((x, y) => { const p = F(x, y); return [p[0] * 0.93, p[1], p[2] + 0.17]; }, span(-1, 1, 6), [0.02, 0.45, 0.9], M.void, { group: 'bfb' }); B.patch((x, y) => { const p = R(x, y); return [p[0] * 0.93, p[1], p[2] - 0.15]; }, span(-1, 1, 6), [0.02, 0.45, 0.88], M.void, { group: 'bbb' });
  const floor = (z0, z1, w) => B.patch((x, z) => [x * w, g.yB(z) + 0.02, z], [-1, 1], span(z0, z1, 3), M.void, { group: 'floor', away: [0, 2, 0] });
  const fw = Math.min(0.72, g.W(g.zNose) - 0.1); floor(g.zNose + 0.25, g.zf - g.Ra * 0.9, fw); floor(g.zf - g.Ra, g.zf + g.Ra, S.track / 2 - S.tw / 2 - 0.1); floor(g.zf + g.Ra, g.zr - g.Ra, g.W(0) * 0.93); floor(g.zr - g.Ra, g.zr + g.Ra, S.track / 2 - S.tw / 2 - 0.1); floor(g.zr + g.Ra * 0.9, g.zTail - 0.2, fw);
  if (!low) { B.box(0, g.yB(0) + 0.0, 0.1, 0.06, 0.03, S.wb * 0.42, M.steel); for (const z of [g.zf, g.zr]) B.box(0, S.r - 0.02, z, S.track / 2 - 0.16, 0.03, 0.035, M.steel); }

  // ---- mirrors
  { const z = g.zA + g.cA + 0.20, y = g.topY(g.bF, z) + 0.085, x = g.side(z, 0.95)[0] + 0.10;
    B.patch((u, v) => { const a = u * Math.PI * 2, b = v * Math.PI, k = (t) => Math.sign(t) * Math.pow(Math.abs(t), 0.7); return [x + k(Math.cos(a)) * Math.sin(b) ** 0.7 * 0.095, y + k(Math.sin(a)) * Math.sin(b) ** 0.7 * 0.062, z - Math.cos(b) * 0.055]; }, low ? 6 : 12, low ? 3 : 6, M.paint, { mirror: true, panel: 7, group: 'mir', solid: true });
    B.patch((u, v) => [x + (u - 0.5) * 0.15, y + (v - 0.5) * 0.085, z + 0.058], 1, 1, M.chrome, { mirror: true, panel: 7, group: 'mirg', away: [x, y, z - 1] }); B.box(x - 0.10, y - 0.045, z + 0.0, 0.05, 0.012, 0.02, M.gloss, { mirror: true, panel: 7 }); }
  // ---- cabin
  { const P = g.seat3, fy = g.yB(0) + 0.10, belt = g.yT(0), rear = g.bed ? g.zD - 0.08 : g.zD - 0.1, w0 = Math.min(0.8, g.W(0) - 0.1);
    B.patch((z, k) => [lerp(g.W(z) - 0.09, g.W(z) - 0.11, k), lerp(fy, belt - 0.05, k), z], span(g.zA + 0.1, rear, 2), [0, 1], M.cloth, { mirror: true, group: 'tub', decal: INNER, inward: true }); B.patch((x, z) => [x, fy, z], [-w0, w0], [g.zA, rear], M.cloth, { group: 'tubf', away: [0, 0, 0] });
    B.patch((x, y) => [x, y, g.zA + 0.12], [-w0, w0], [fy, belt - 0.06], M.cloth, { group: 'tubh', away: [0, 0.6, -5] });
    if (g.bed || g.open) B.patch((x, y) => [x, y, rear], [-w0, w0], [fy, belt - 0.03], M.cloth, { group: 'tubr', away: [0, 0.6, 5] }); else if (!g.bbox) B.patch((x, z) => [x, belt - 0.05, z], [-w0 + 0.06, w0 - 0.06], [P.z + 0.72, g.zD - 0.12], M.cloth, { group: 'shelf', away: [0, 0, 1] });
    const d0z = g.zA + 0.19, d1z = Math.max(d0z + 0.2, P.wheel[2] - 0.12); B.box(0, belt - 0.07, (d0z + d1z) / 2, w0 - 0.08, 0.075, (d1z - d0z) / 2, M.black, { taper: 0.94 });
    const bt = P.y + 0.44 * P.k; for (const s of [1, -1]) { B.box(s * P.x, P.y - 0.08, P.z, 0.22, 0.08, 0.25, M.seat); B.box(s * P.x, (P.y + bt) / 2, P.z + 0.29, 0.20, (bt - P.y) / 2, 0.05, M.seat, { rx: 0.20, taper: 0.86 }); }   // low backs: you should see who is driving
    const [wx, wy, wz] = P.wheel; B.patch((u, v) => { const a = u * Math.PI * 2, b = v * Math.PI * 2, rr = 0.165 + Math.cos(b) * 0.014, y = Math.sin(a) * rr, z = Math.sin(b) * 0.014; return [wx + Math.cos(a) * rr, wy + y * 0.92 - z * 0.38, wz + y * 0.38 + z * 0.92]; }, low ? 9 : 14, low ? 3 : 5, M.black, { group: 'wheel', away: [wx, wy, wz] });
    if (!low) { B.box(wx, wy, wz + 0.004, 0.15, 0.016, 0.008, M.black, { rx: -0.39 }); B.box(wx, wy - 0.02, wz - 0.10, 0.022, 0.022, 0.10, M.black, { rx: -0.39 }); }
  }
  if (!low) { // wipers, door-top seal, aerial, fuel door
    for (const [x0, a1] of [[-0.42, 0.18], [0.12, 0.72]]) B.patch((u, k) => { const p = g.screen(lerp(x0, a1, u) / 1, 0.02 + u * 0.10 + k * 0.018); return [p[0], p[1] + 0.012, p[2] - 0.012]; }, 4, [0, 1], M.black, { group: 'wip' + x0 });
    if (g.aerial) B.box(0, g.roof(0, 0.82)[1] + 0.022, g.roof(0, 0.82)[2], 0.014, 0.022, 0.05, M.gloss, { taper: 0.55 });
    const fz = g.zr - 0.02, c = 0.60; B.patch((u, r1) => { const a = u * Math.PI * 2, z = fz + 0.10 + Math.cos(a) * 0.065 * r1, v = c + Math.sin(a) * 0.09 * r1; const p = g.side(z, v); return [p[0] + 0.002, p[1], p[2]]; }, 14, [0.94, 1.03], M.void, { group: 'fuel' });
  }
  const solid = B.finish(), glass = G.finish(), last = PANELS.length;
  const panes = G.panes.map((p) => { const i = G.parts.indexOf(p.p), o = glass.ranges[i][0]; return { a: p.a + o, b: p.b + o, c: [p.c[0], p.c[1] - COM_H, p.c[2]] }; });
  return { solid, glass, panes, lamps, tris: (solid.index.length + glass.index.length) / 3 };
}

/** Where the in-car cameras sit, in body space (origin at the centre of mass). */
export function viewPoints(style) {
  const g = shapeOf(style), S = g.seat3, z = g.zA - 0.12;
  return {
    cockpit: [-S.x, S.y - COM_H + 0.74 * S.k, S.z - 0.16],
    hood: [0, g.topY(0, z) - COM_H + 0.30, z],
  };
}
