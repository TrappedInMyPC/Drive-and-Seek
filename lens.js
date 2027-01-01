// Stylised splashes on the camera lens: a small 2D canvas under the HUD that only works while something is on it.
import { clamp } from './config.js?v=mydat5n5';

const LIFE = 5;
export class LensSplat {
  constructor(parentEl) {
    this.parent = parentEl || null;
    this.enabled = true;
    this.drops = []; this.max = 110; this.w = this.h = 0; this.clean = true; this.sprites = null;
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', display: 'none' });
    this.g = this.canvas.getContext('2d');
    this.parent?.appendChild(this.canvas);
  }

  /** Stamps, drawn once: 0-2 are bursts (a pool with streaks and beads thrown outwards), 3-4 single drops. */
  makeSprites() {
    const R = Math.random;
    this.sprites = Array.from({ length: 5 }, (_, k) => {
      const c = document.createElement('canvas'); c.width = c.height = 192;
      const g = c.getContext('2d'), burst = k < 3, n = 26, p1 = R() * 6, p2 = R() * 6;
      g.translate(96, 96); g.fillStyle = 'rgb(104,6,9)';
      g.beginPath();
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * 6.2832, r = burst ? 34 + 7 * Math.sin(a * 3 + p1) + 5 * Math.sin(a * 7 + p2) : 66 + 4 * Math.sin(a * 2 + p1) + 2 * Math.sin(a * 5 + p2);
        if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.fill();
      if (burst) for (let i = 0; i < 26; i++) {
        const a = R() * 6.2832, d = 44 + R() * 46, r = 1.2 + R() * R() * 7, w = 1 + R() * 5, x = Math.cos(a), y = Math.sin(a);
        if (R() < 0.65) { g.beginPath(); g.moveTo(-y * w + x * 26, x * w + y * 26); g.lineTo(y * w + x * 26, -x * w + y * 26); g.lineTo(x * d, y * d); g.fill(); }
        g.beginPath(); g.ellipse(x * d, y * d, r * (1 + R() * 0.8), r, a, 0, 6.2832); g.fill();
      }
      // thickness: darker rim, a soft catch of light
      g.globalCompositeOperation = 'source-atop';
      const f = g.createRadialGradient(-6, -10, 4, 0, 0, burst ? 60 : 72);
      f.addColorStop(0, 'rgba(150,18,18,.55)'); f.addColorStop(0.6, 'rgba(96,4,8,0)'); f.addColorStop(1, 'rgba(34,0,4,.75)');
      g.fillStyle = f; g.fillRect(-96, -96, 192, 192);
      g.strokeStyle = 'rgba(255,215,200,.20)'; g.lineWidth = burst ? 3 : 5; g.lineCap = 'round';
      g.beginPath(); g.arc(0, 0, burst ? 22 : 44, 3.8, 4.5); g.stroke();
      return c;
    });
  }

  resize() {
    const w = this.parent?.clientWidth || innerWidth, h = this.parent?.clientHeight || innerHeight;
    const k = Math.min(1, 720 / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k);
    if (W !== this.w || H !== this.h) { this.canvas.width = this.w = W; this.canvas.height = this.h = H; }
  }

  /** power 0..1 by impact speed. Calls stack. */
  splat(power = 0.6) {
    if (!this.enabled || !(power > 0)) return;
    this.sprites || this.makeSprites();
    this.resize();
    const p = clamp(power, 0.1, 1), S = Math.min(this.w, this.h), n = Math.round(8 + 20 * p);
    const cx = this.w * (0.3 + Math.random() * 0.4), cy = this.h * (0.35 + Math.random() * 0.3);
    for (let i = 0; i < n; i++) {
      if (this.drops.length >= this.max) this.drops.shift();
      const a = Math.random() * 6.2832, big = i < 2 + 3 * p, far = big ? 0.34 + Math.random() * 0.3 : 0.14 + Math.random() * 0.62;
      const size = S * (big ? 0.10 + Math.random() * 0.11 * p : 0.005 + Math.random() * 0.013);
      this.drops.push({
        x: cx + Math.cos(a) * far * this.w, y: cy + Math.sin(a) * far * this.h, r: size, a: big ? Math.random() * 6.28 : a, stretch: big ? 1 + Math.random() * 0.22 : 1 + Math.random() * Math.random() * 1.8,
        img: big ? (Math.random() * 3) | 0 : 3 + ((Math.random() * 2) | 0), t: 0, life: LIFE * (0.65 + Math.random() * 0.45), run: Math.random() < 0.55 ? (big ? size * 0.35 : size * 1.5) * (0.3 + Math.random() * 0.7) : 0, trail: 0, alpha: 0.84 + Math.random() * 0.12,
      });
      if (big) for (let j = 0; j < 5; j++) { // spray round the big ones
        const d = this.drops[this.drops.length - 1 - j], b = Math.random() * 6.2832, q = d.r * (1.15 + Math.random() * 1.1), z = d.r * (0.02 + Math.random() * 0.06);
        this.drops.push({ x: d.x + Math.cos(b) * q, y: d.y + Math.sin(b) * q, r: z, a: b, stretch: 1 + Math.random() * 1.2, img: 3 + (j & 1), t: 0, life: d.life * 0.8, run: 0, trail: 0, alpha: 0.85 });
      }
    }
    this.canvas.style.display = 'block'; this.clean = false;
  }

  update(dt, speed = 0) {
    if (this.clean) return;
    if (!this.drops.length) { this.clear(); return; }
    this.resize();
    const g = this.g, wind = clamp(Math.abs(speed) / 40, 0, 1.4), wipe = 1 + wind * 1.3;
    g.clearRect(0, 0, this.w, this.h);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.t += dt * wipe;
      if (d.t >= d.life) { this.drops.splice(i, 1); continue; }
      const k = d.t / d.life, thin = 1 - k * 0.45;
      // runs down the glass, and outwards when the car is quick
      const down = d.run * (1 - k), ox = (d.x / this.w - 0.5) * wind * d.r * 2.2, oy = (d.y / this.h - 0.5) * wind * d.r * 1.6;
      d.x += ox * dt; d.y += (down * 2.4 + oy) * dt; d.trail += down * 2.4 * dt;
      g.globalAlpha = d.alpha * Math.min(1, d.t * 24) * Math.min(1, (1 - k) * 1.9);
      if (d.trail > 2) { // smear left behind
        g.fillStyle = 'rgba(112,8,12,.42)';
        const w = d.r * (d.img < 3 ? 0.16 : 0.5) * thin;
        g.beginPath(); g.moveTo(d.x - w * 0.35, d.y - d.trail - d.r * 0.4); g.lineTo(d.x + w * 0.35, d.y - d.trail - d.r * 0.4); g.lineTo(d.x + w, d.y); g.lineTo(d.x - w, d.y); g.fill();
      }
      const s = d.r * thin * 1.5;
      g.save(); g.translate(d.x, d.y); g.rotate(d.a); g.scale(d.stretch, 1);
      g.drawImage(this.sprites[d.img], -s, -s, s * 2, s * 2);
      g.restore();
    }
    g.globalAlpha = 1;
  }

  clear() {
    this.drops.length = 0;
    if (this.w) this.g.clearRect(0, 0, this.w, this.h);
    this.canvas.style.display = 'none'; this.clean = true;
  }
  dispose() { this.clear(); this.canvas.remove(); }
}
