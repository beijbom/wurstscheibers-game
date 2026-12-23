// Draws a game. Call reset() with a fresh state, observe() after every tick,
// and draw(alpha) every frame, alpha being progress (0..1) into the next tick.
import { DX, DY, BOX_SIZE, MEGA, PIXIE, SCHIEBER, RAPID, inBlast } from '/shared/sim.js';

export const COLORS = ['#f2b61f', '#ff5a47'];
const HEAD = '#ffffff';
const BOX = '#c4102e';
export const BOX_NAMES = {
  [MEGA]: 'Mega Blaster', [PIXIE]: 'Pixie Blaster', [SCHIEBER]: 'Wurst Schieber', [RAPID]: 'Rapid Fire',
};
const GLYPHS = { // 5×5 pixels
  [MEGA]: ['.###.', '#####', '#####', '#####', '.###.'],
  [PIXIE]: ['.....', '.....', '..#..', '.....', '.....'],
  [SCHIEBER]: ['#.#.#', '#.#.#', '.....', '.#.#.', '.#.#.'],
  [RAPID]: ['..#..', '.....', '..#..', '.....', '..#..'],
};
const THICKNESS = 0.72; // of a cell; the gap keeps parallel tails readable
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tails = document.createElement('canvas');
    this.tailCtx = this.tails.getContext('2d');
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  reset(state) {
    this.state = state;
    this.paths = state.players.map((p) => [{ x: p.x, y: p.y, dir: -1 }]);
    this.effects = [];
    this.shake = 0;
    this.resize();
  }

  resize() {
    if (!this.state) return;
    const { width, height } = this.state.config;
    const dpr = window.devicePixelRatio || 1;
    const box = this.canvas.parentElement;
    const cell = Math.max(1, Math.floor(Math.min(
      ((box.clientWidth - 24) * dpr) / width, ((box.clientHeight - 16) * dpr) / height)));
    this.cell = cell;
    for (const c of [this.canvas, this.tails]) { c.width = width * cell; c.height = height * cell; }
    this.canvas.style.width = `${(width * cell) / dpr}px`;
    this.canvas.style.height = `${(height * cell) / dpr}px`;
    this.redrawTails();
  }

  redrawTails() {
    this.tailCtx.clearRect(0, 0, this.tails.width, this.tails.height);
    // The newest cell is left out: draw() animates it.
    this.paths.forEach((path, i) => {
      for (let n = 0; n < path.length - 1; n++) this.commit(path, n, i);
    });
  }

  commit(path, n, player) {
    const to = path[n], from = path[n - 1];
    if (to.gone) return;
    const joined = from && !from.gone && to.dir >= 0;
    this.segment(this.tailCtx, to, joined ? 1 : 0, COLORS[player], joined ? from : to);
  }

  /** A bar growing out of `from` towards `to`; edges are handled by drawing both ends. */
  segment(ctx, to, amount, color, from) {
    const c = this.cell, pad = (c * (1 - THICKNESS)) / 2, size = c - 2 * pad;
    const dx = to.dir >= 0 ? DX[to.dir] : 0, dy = to.dir >= 0 ? DY[to.dir] : 0;
    ctx.fillStyle = color;
    const bar = (x, y) => {
      const ex = x + dx * amount, ey = y + dy * amount;
      ctx.fillRect(Math.min(x, ex) * c + pad, Math.min(y, ey) * c + pad,
        Math.abs(ex - x) * c + size, Math.abs(ey - y) * c + size);
    };
    bar(from.x, from.y);
    if (amount > 0 && (from.x + dx !== to.x || from.y + dy !== to.y)) bar(to.x - dx, to.y - dy);
  }

  observe(state, { quiet = false } = {}) {
    this.state = state;
    const { config } = state;
    state.players.forEach((p, i) => {
      const path = this.paths[i], last = path[path.length - 1];
      if (last.x === p.x && last.y === p.y) return;
      path.push({ x: p.x, y: p.y, dir: p.dir });
      if (!quiet) this.commit(path, path.length - 2, i);
    });
    const blasts = state.events.filter((e) => e.type === 'explosion');
    if (config.blastCarves && blasts.length) {
      for (const path of this.paths) for (const cell of path) {
        if (blasts.some((b) => inBlast(b, cell.x, cell.y))) cell.gone = true;
      }
      if (!quiet) this.redrawTails();
    }
    if (quiet) return;
    const now = performance.now();
    for (const e of state.events) {
      if (e.type === 'explosion') {
        this.effects.push({ ...e, at: now, life: 380 });
        this.shake = Math.max(this.shake, e.radius / 14);
      } else if (e.type === 'pickup') {
        this.effects.push({ ...e, at: now, life: 1800 });
      } else if (e.type === 'death') {
        const bits = Array.from({ length: 40 }, () => {
          const angle = Math.random() * Math.PI * 2, speed = 4 + Math.random() * 22;
          return [Math.cos(angle) * speed, Math.sin(angle) * speed];
        });
        this.effects.push({ ...e, at: now, life: 900, bits });
        this.shake = 1.4;
      }
    }
  }

  draw(alpha) {
    if (!this.state) return;
    const { ctx, cell: c, state } = this;
    const { missileSpeed } = state.config;
    const now = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a0d10';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.shake > 0.03 && !calm.matches) {
      ctx.translate((Math.random() - 0.5) * this.shake * c, (Math.random() - 0.5) * this.shake * c);
      this.shake *= 0.88;
    }
    ctx.drawImage(this.tails, 0, 0);

    for (const box of state.boxes) {
      ctx.fillStyle = BOX;
      ctx.fillRect(box.x * c, box.y * c, BOX_SIZE * c, BOX_SIZE * c);
      ctx.fillStyle = HEAD;
      GLYPHS[box.kind].forEach((row, gy) => [...row].forEach((pixel, gx) => {
        if (pixel === '#') ctx.fillRect((box.x + 1 + gx) * c, (box.y + 1 + gy) * c, c, c);
      }));
    }

    state.players.forEach((p, i) => {
      const path = this.paths[i], to = path[path.length - 1], from = path[path.length - 2] ?? to;
      const amount = !p.alive || state.over ? 1 : alpha;
      if (!to.gone) this.segment(ctx, to, path.length > 1 ? amount : 0, COLORS[i], from.gone ? { x: to.x - DX[to.dir], y: to.y - DY[to.dir] } : from);
      // Head marker, slightly larger than the tail
      const back = path.length > 1 ? 1 - amount : 0;
      const hx = to.x - (to.dir >= 0 ? DX[to.dir] * back : 0), hy = to.y - (to.dir >= 0 ? DY[to.dir] * back : 0);
      ctx.fillStyle = p.alive ? HEAD : COLORS[i];
      ctx.fillRect((hx - 0.2) * c, (hy - 0.2) * c, c * 1.4, c * 1.4);
    });

    for (const m of state.missiles) {
      const back = missileSpeed * (1 - alpha);
      const x = m.x - DX[m.dir] * back, y = m.y - DY[m.dir] * back;
      for (let i = 0; i < 5; i++) { // short fading streak
        ctx.globalAlpha = 1 - i / 5;
        ctx.fillStyle = i ? COLORS[m.owner] : HEAD;
        ctx.fillRect((x - DX[m.dir] * i) * c, (y - DY[m.dir] * i) * c, c, c);
      }
      ctx.globalAlpha = 1;
    }

    this.effects = this.effects.filter((e) => now - e.at < e.life);
    for (const e of this.effects) {
      const t = (now - e.at) / e.life;
      ctx.globalAlpha = 1 - t;
      if (e.type === 'explosion') {
        // Drawn at its true deadly radius
        const radius = (e.radius + 0.5) * c * Math.min(1, 0.4 + t * 3);
        ctx.beginPath();
        ctx.arc((e.x + 0.5) * c, (e.y + 0.5) * c, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - t)})`;
        ctx.fill();
        ctx.lineWidth = c * 0.6;
        ctx.strokeStyle = COLORS[e.owner];
        ctx.stroke();
      } else if (e.type === 'pickup') {
        ctx.globalAlpha = Math.min(1, 3 - 3 * t); // stay readable, then fade
        const size = Math.max(5 * c, 14 * (window.devicePixelRatio || 1));
        ctx.font = `700 ${size}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.fillStyle = COLORS[e.player];
        const label = `${BOX_NAMES[e.kind]}!`, half = ctx.measureText(label).width / 2;
        const x = Math.min(this.canvas.width - half * 2 - c, Math.max(c, (e.x + BOX_SIZE / 2) * c - half));
        ctx.fillText(label, x, Math.max(size, (e.y - 1 - 5 * t) * c));
      } else {
        ctx.fillStyle = COLORS[e.player];
        const ease = 1 - (1 - t) ** 2;
        for (const [dx, dy] of e.bits) ctx.fillRect((e.x + dx * ease) * c, (e.y + dy * ease) * c, c, c);
      }
    }
    ctx.globalAlpha = 1;
  }
}
