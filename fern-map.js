// Where things are in the condensed Fernandina Beach.
// Source: OpenStreetMap (street layout (c) OpenStreetMap contributors). The real grid leans about 7 degrees clockwise; here it is squared to the axes:
// north = -z, east = +x. Real blocks are about 84 m x 140 m centre to centre; here 54-60 m x 80-84 m (0.6), street widths kept.
export const HALF = 300;
export const FRONT = -178, RAIL = -168, SIDING = -163.6;
export const AVE = { 2: -108, 3: -52, 4: 4, 5: 60, 6: 114, 7: 168, 8: 222 };      // N-S numbered streets, x of the centreline
export const ROW = { broome: -164, alachua: -84, centre: 0, ash: 84, beech: 164 };  // E-W streets, z of the centreline
export const CW = 8.8, SW = 4.5, W8 = 6.5;                                          // half widths: Centre with its parking, ordinary streets, 8th
export const EAST = 263, NORTH = -201, SOUTH = 201, SHORE = -190, QUAY = -214, WATER = -1.7;
export const COLS = [[-160, -112.5], [-103.5, -56.5], [-47.5, -.5], [8.5, 55.5], [64.5, 109.5], [118.5, 163.5], [172.5, 215.5], [228.5, 262]];
export const ROWS = [[-200, -168.5], [-159.5, -88.5], [-79.5, -8.8], [8.8, 79.5], [88.5, 159.5], [168.5, 200]];
export const MARINA = [-214, -72, -184, 112];                                       // the filled land west of Front Street
export const RAMP = { x0: -222, x1: -200, z0: 78.5, z1: 89.5, y: -2.7 };             // public boat ramp at the foot of Ash Street
export const inRamp = (x, z) => x > RAMP.x0 && x < RAMP.x1 && z > RAMP.z0 && z < RAMP.z1;
export const rampY = (x) => { const t = Math.min(1, Math.max(0, (RAMP.x1 - x) / (RAMP.x1 - RAMP.x0))); return RAMP.y * t * t * (3 - 2 * t) * .999; };
// docks: ax, az, bx, bz, width. The long outer float slants south-west like the real one.
export const DOCKS = [[-249, 12, -281, 166, 6], [-249, -12, -252, -92, 6], [-233, 13, -250, 100, 5.4], [-212, 100, -269, 100, 6.4], [-236, 101, -242, 125, 6], [-245.4, 138, -253, 168, 7.6], [-250, 166, -284, 166, 7], [-212, -60, -253, -60, 5.6], [-205, 110, -210, 164, 7]];
export const TRAIN = { period: 84, speed: 11, len: 74, from: 270, span: 540 };       // one freight every 84 s, northbound to the port

const Z = [ // x0, z0, x1, z1, name
  [-254, -16, -212, 16, 'Harbor Restaurant Pier'], [-300, -110, -214, 180, 'Harbor Marina'], [-214, -72, -183, -14, 'Marina Lot A'], [-214, -14, -183, 15, 'Front and Centre Plaza'], [-214, 15, -183, 62, 'Marina Lot B'], [-214, 62, -183, 77, 'Shrimping Museum'], [-225, 77, -183, 91, 'Boat Ramp'], [-214, 91, -183, 170, 'Shrimp Docks'],
  [-162, 10, -146, 46, 'The Old Depot'], [-160, 46, -112, 80, 'Harbor Front Hotel'], [-81, -34, -71, -8, 'Jean Ribault Park'], [8, -46, 33, -8, 'Post Office'], [31, 8, 56, 46, 'Courthouse Square'], [228, -46, 262, -8, "St. Peter's Church"], [228, -160, 262, -80, 'Old Church Cemetery'], [172, -160, 216, -50, 'The Swamp'], [118, -80, 137, -8, 'Methodist Church'], [84, -70, 110, -46, 'Presbyterian Church'], [8, -201, 56, -168, "St. Michael's Church"], [64, 8, 88, 44, 'Festival Lot'], [-104, 88, -74, 116, 'City Hall'], [-160, 88, -112, 160, 'Net Works'], [172, 44, 192, 66, 'Tabby House'], [118, 88, 164, 160, 'Silk Stocking District'], [228, 8, 262, 80, 'Grand Oak Plaza'],
];
const near = (v, o, w) => { for (const k in o) if (Math.abs(v - o[k]) < w) return k; return null; };
const NTH = { 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th', 7: '7th', 8: '8th' };
export function areaName(x, z) {
  if (Math.abs(z) < CW + 1 && x > -184) return x > 222 ? 'Atlantic Avenue' : 'Centre Street';
  const a = near(x, AVE, 6), r = near(z, ROW, 6); if (x > -186) { if (r) return r[0].toUpperCase() + r.slice(1) + ' Street'; if (x < -161) return 'Front Street'; if (a) return (z < 0 ? 'North ' : 'South ') + NTH[a] + ' Street'; }
  for (const q of Z) if (x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3]) return q[4];
  if (x > 262 || z < -200 || z > 200) return 'Edge of Town'; const c = COLS.findIndex((q) => x >= q[0] && x <= q[1]); if (Math.abs(z) < 42 && c >= 0) return 'Centre Street Shops'; return z < 0 ? 'North Side' : 'South Side';
}
