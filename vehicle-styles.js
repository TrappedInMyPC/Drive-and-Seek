// Dimensions shared by the car physics and the car models. Metres. Nose is at -Z.
// All styles have the same mass, power and grip, so the choice is about looks and size.
export const COM_H = 0.46;      // body origin (centre of mass) above the ground when the car is at rest
export const MASS = 1150;

// hull: belly, raised nose/tail tip and belt heights above the ground; cab: z of the cabin hull (base front, roof front, roof rear, base rear)
export const STYLES = [
  { name: 'Coupe', tag: 'Nineties rotary, revs for ever', L: 4.36, W: 1.86, H: 1.29, wb: 2.56, zf: -1.32, track: 1.58, r: 0.335, tw: 0.235, hull: [0.235, 0.43, 0.86], cab: [-0.95, -0.3, 0.75, 1.55], doorZ: 0.12 },
  { name: 'Hatch', tag: 'Hot hatch, cocks a rear wheel', L: 3.96, W: 1.78, H: 1.47, wb: 2.52, zf: -1.22, track: 1.51, r: 0.320, tw: 0.205, hull: [0.235, 0.43, 0.92], cab: [-1.05, -0.42, 1.35, 1.78], doorZ: -0.12 },
  { name: 'Pickup', tag: 'Diesel truck, brings its own shed', L: 5.02, W: 1.94, H: 1.80, wb: 3.08, zf: -1.56, track: 1.62, r: 0.395, tw: 0.265, hull: [0.30, 0.52, 1.02], cab: [-1.0, -0.42, 0.72, 0.95], doorZ: -0.35 },
  { name: 'Muscle', tag: 'Big V8, small subtlety', L: 4.78, W: 1.92, H: 1.37, wb: 2.78, zf: -1.44, track: 1.62, r: 0.350, tw: 0.265, hull: [0.235, 0.43, 0.86], cab: [-0.82, -0.15, 0.75, 1.6], doorZ: 0.12 },
  { name: 'Supercar', tag: 'Mid-engine V10 door wedge', L: 4.44, W: 1.97, H: 1.17, wb: 2.64, zf: -1.33, track: 1.67, r: 0.345, tw: 0.285, hull: [0.215, 0.41, 0.80], cab: [-1.15, -0.38, 0.35, 1.45], doorZ: -0.10 },
  { name: 'Roadster', tag: 'Open top, flat-plane V8, bugs in teeth', L: 4.22, W: 1.88, H: 1.23, wb: 2.52, zf: -1.27, track: 1.60, r: 0.335, tw: 0.255, hull: [0.225, 0.42, 0.84], cab: [-0.72, -0.22, 0.72, 0.95], doorZ: 0.05 },
  { name: 'Bubble', tag: 'Air-cooled, unbothered', L: 4.04, W: 1.66, H: 1.50, wb: 2.40, zf: -1.20, track: 1.38, r: 0.325, tw: 0.175, hull: [0.240, 0.43, 0.88], cab: [-0.75, -0.28, 0.62, 1.45], doorZ: -0.08 },
  { name: 'Rally', tag: 'Turbo saloon, thinks it is raining', L: 4.44, W: 1.82, H: 1.45, wb: 2.58, zf: -1.32, track: 1.55, r: 0.335, tw: 0.225, hull: [0.250, 0.44, 0.92], cab: [-0.95, -0.35, 0.85, 1.35], doorZ: -0.15 },
  { name: 'Tuner', tag: 'Straight-six turbo, all bonnet', L: 4.58, W: 1.88, H: 1.29, wb: 2.62, zf: -1.40, track: 1.60, r: 0.345, tw: 0.255, hull: [0.225, 0.42, 0.86], cab: [-0.66, 0.0, 0.85, 1.6], doorZ: 0.20 },
  { name: 'Micro', tag: 'Three cylinders, one big dream', L: 2.98, W: 1.60, H: 1.56, wb: 1.96, zf: -0.99, track: 1.37, r: 0.285, tw: 0.165, hull: [0.235, 0.42, 0.95], cab: [-0.98, -0.45, 1.0, 1.32], doorZ: -0.06 },
  { name: 'Van', tag: 'Diesel box, parcels not included', L: 4.92, W: 1.98, H: 2.16, wb: 3.02, zf: -1.58, track: 1.68, r: 0.350, tw: 0.225, hull: [0.270, 0.47, 1.10], cab: [-2.02, -1.32, 2.2, 2.35], doorZ: -0.70 },
  { name: 'Offroader', tag: 'Upright straight-six, afraid of nothing', L: 4.08, W: 1.88, H: 1.90, wb: 2.46, zf: -1.23, track: 1.58, r: 0.405, tw: 0.265, hull: [0.340, 0.56, 1.10], cab: [-0.82, -0.62, 1.7, 1.85], doorZ: -0.12 },
];

// Panels that can hang loose and then break off. Bit order is part of the network format.
export const PANELS = ['bumperF', 'bumperR', 'bonnet', 'boot', 'doorL', 'doorR', 'mirrorL', 'mirrorR'];

// Rough panel centres in body space, for deciding which panel a hit weakens.
export function panelCentres(style) {
  const S = STYLES[style], h = S.H - COM_H, doorZ = S.doorZ, gate = style === 2 || style === 10 || style === 11;
  return [
    [0, 0.0, -S.L / 2 + 0.1], [0, 0.05, S.L / 2 - 0.1],
    [0, 0.35, S.zf - 0.1], [0, gate ? 0.3 : 0.45, S.L / 2 - 0.25],
    [-S.W / 2, 0.15, doorZ], [S.W / 2, 0.15, doorZ],
    [-S.W / 2 - 0.08, h * 0.62, doorZ - 0.6], [S.W / 2 + 0.08, h * 0.62, doorZ - 0.6],
  ];
}
