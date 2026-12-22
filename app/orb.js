// Rainbow particle-sphere HUD renderer, inspired by a glowing 3D particle orb.
class Orb {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.level = 0;
    this.target = 0;
    this.mode = "idle";
    this.muted = false;
    this.active = false;
    this.frame = null;
    this.lastDraw = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");

    // Precompute 1,700 points on a unit sphere using Fibonacci spiral + jitter.
    const count = 1700;
    this.points = new Float32Array(count * 4); // x, y, z, size
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i + ((i * 1.6180339) % 1) * 0.35;
      const jitter = 0.92 + ((i * 73) % 19) * 0.006;
      const px = Math.cos(theta) * r * jitter;
      const py = y * jitter;
      const pz = Math.sin(theta) * r * jitter;
      const idx = i * 4;
      this.points[idx] = px;
      this.points[idx + 1] = py;
      this.points[idx + 2] = pz;
      this.points[idx + 3] = 0.7 + ((i * 29) % 10) * 0.08;
    }

    document.addEventListener("visibilitychange", () => {
      if (this.active) this.run();
    });
  }

  set(level) {
    this.target = Math.max(0, Math.min(1, level));
  }

  setMode(mode, muted = false) {
    this.mode = mode;
    this.muted = muted;
  }

  start() {
    this.active = true;
    this.run();
  }

  stop() {
    this.active = false;
    cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  run() {
    if (!this.active || this.frame || document.hidden) return;
    const step = (time) => {
      this.frame = null;
      if (!this.active || document.hidden) return;
      // 30fps is plenty for smooth ambient rotation and voice pulsing.
      if (time - this.lastDraw >= 32) {
        this.lastDraw = time;
        this.level += (this.target - this.level) * 0.25;
        this.draw(this.still.matches ? 0 : time);
        if (this.still.matches) return;
      }
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  draw(time) {
    const { canvas, ctx } = this;
    const width = canvas.clientWidth || 88;
    const height = canvas.clientHeight || 88;
    const ratio = Math.min(2, devicePixelRatio) || 1;
    const targetW = Math.round(width * ratio);
    const targetH = Math.round(height * ratio);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(cx, cy) - 2;

    // Deep obsidian sphere backdrop
    const bg = ctx.createRadialGradient(
      cx - radius * 0.2,
      cy - radius * 0.2,
      radius * 0.1,
      cx,
      cy,
      radius,
    );
    bg.addColorStop(0, "#0b101d");
    bg.addColorStop(0.75, "#05070e");
    bg.addColorStop(1, "#020308");
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();

    const speed =
      this.mode === "working"
        ? 0.0014
        : this.mode === "listening"
          ? 0.0009
          : 0.00035;
    const angle = time * speed;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const pulse =
      1 +
      this.level * 0.12 +
      (this.mode === "listening" && !this.muted
        ? 0.03 * Math.sin(time * 0.006)
        : 0);

    const pts = this.points;
    for (let i = 0; i < pts.length; i += 4) {
      const ox = pts[i];
      const oy = pts[i + 1];
      const oz = pts[i + 2];
      const size = pts[i + 3];

      const rx = ox * cosA - oz * sinA;
      const rz = ox * sinA + oz * cosA;
      if (rz < -0.15) continue;

      const depth = (rz + 1) * 0.5;
      const sx = cx + rx * radius * 0.94 * pulse;
      const sy = cy + oy * radius * 0.94 * pulse;

      // Spectrum left-to-right: red(5) -> yellow(55) -> green(135) -> cyan(185) -> blue(228)
      const t = Math.max(0, Math.min(1, (rx + 1) * 0.5));
      const hue = this.muted ? 350 : 8 + t * 222;
      const sat = this.muted ? 85 : 94;
      const light = 52 + depth * 22 + this.level * 12;
      const alpha = (0.28 + depth * 0.72) * (this.mode === "idle" ? 0.92 : 1);

      ctx.fillStyle = `hsla(${hue | 0},${sat}%,${Math.min(82, light | 0)}%,${alpha.toFixed(2)})`;
      ctx.fillRect(sx, sy, size, size);
    }
  }
}
