/**
 * Atomizer Mist Engine: a lightweight canvas particle system for the
 * perfume spray / layering blend effects. GPU friendly by construction:
 * particles are composited canvas circles driven by a single
 * requestAnimationFrame loop that only runs while particles are alive.
 * Fully disabled under prefers-reduced-motion.
 */

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number; // 0..1 remaining
  decay: number;
  size: number;
  grow: number;
  color: string;
  alpha: number;
}

export interface SprayOptions {
  x: number;
  y: number;
  /** Direction in radians; -Math.PI/2 is straight up. */
  angle?: number;
  spread?: number;
  count?: number;
  colors: string[];
  power?: number;
}

/** Accent hue per accord family (mist tinting). */
export function accordColor(name: string): string {
  const n = name.toLowerCase();
  const has = (...keys: string[]) => keys.some((k) => n.includes(k));
  if (has('citrus', 'lemon', 'bergamot', 'grapefruit', 'mandarin', 'orange', 'lime')) return '#E8B84B';
  if (has('aquatic', 'marine', 'ozonic', 'watery', 'sea')) return '#7FC4C9';
  if (has('floral', 'rose', 'jasmine', 'violet', 'lily')) return '#E8A0BF';
  if (has('oud', 'agarwood', 'smoky', 'incense', 'birch')) return '#8A5A33';
  if (has('amber', 'vanilla', 'tonka', 'benzoin', 'honey', 'sweet', 'caramel')) return '#C98A4B';
  if (has('woody', 'cedar', 'sandal', 'vetiver', 'patchouli')) return '#A0815C';
  if (has('musk', 'powdery', 'iris', 'aldehyde', 'clean')) return '#C9C9D6';
  if (has('spicy', 'cardamom', 'pepper', 'saffron')) return '#C96A4B';
  if (has('fruity', 'apple', 'pear', 'peach', 'plum', 'melon')) return '#D98C6A';
  if (has('green', 'herbal', 'mint', 'basil')) return '#9DC08B';
  if (has('leather', 'animalic')) return '#7A5C48';
  return '#9EB4E8';
}

export function paletteForAccords(accordNames: string[]): string[] {
  const top = accordNames.slice(0, 3).map(accordColor);
  return top.length > 0 ? top : ['#9EB4E8'];
}

class AtomizerEngine {
  private ctx: CanvasRenderingContext2D | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private particles: Particle[] = [];
  private raf = 0;
  private running = false;
  private lastTs = 0;

  reducedMotion(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  detach() {
    window.removeEventListener('resize', this.resize);
    this.stop();
    this.canvas = null;
    this.ctx = null;
  }

  private resize = () => {
    if (!this.canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  /** Release a pressurized cone of mist. No-op under reduced motion. */
  spray(opts: SprayOptions) {
    if (!this.ctx || this.reducedMotion()) return;
    const { x, y, angle = -Math.PI / 2, spread = 0.62, count = 90, colors, power = 1 } = opts;
    for (let i = 0; i < count; i++) {
      const a = angle + (Math.random() - 0.5) * 2 * spread;
      const speed = (1.4 + Math.random() * 4.6) * power;
      const life = 0.55 + Math.random() * 0.75;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life,
        decay: 1 / (life * 60),
        size: 1 + Math.random() * 2.6,
        grow: 0.05 + Math.random() * 0.12,
        color: colors[Math.floor(Math.random() * colors.length)] ?? '#9EB4E8',
        alpha: 0.32 + Math.random() * 0.4,
      });
    }
    this.start();
  }

  private start() {
    if (this.running) return;
    this.running = true;
    this.lastTs = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.ctx && this.canvas) this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    this.particles = [];
  }

  private loop = (ts: number) => {
    if (!this.running || !this.ctx) return;
    const dt = Math.min(50, ts - this.lastTs);
    this.lastTs = ts;
    const step = dt / 16.667;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.globalCompositeOperation = 'lighter';
    this.particles = this.particles.filter((p) => {
      p.life -= p.decay * step;
      if (p.life <= 0) return false;
      // weighted deceleration + gentle buoyancy (mist rises and slows)
      p.vx *= 0.965;
      p.vy = p.vy * 0.965 - 0.012 * step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.size += p.grow * step;
      const a = p.alpha * Math.min(1, p.life * 2.2);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      return true;
    });
    ctx.globalAlpha = 1;
    if (this.particles.length === 0) {
      this.stop();
      return;
    }
    this.raf = requestAnimationFrame(this.loop);
  };
}

export const atomizer = new AtomizerEngine();
