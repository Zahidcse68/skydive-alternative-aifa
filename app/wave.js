// The voice shape: a mountain ridge that rises with the real microphone level.
const hash = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
};
function ridge(x, seed) {
  let value = 0;
  let size = 0.56;
  let rate = 1;
  for (let octave = 0; octave < 6; octave++) {
    value +=
      size * (1 - Math.abs(2 * noise(x * rate + seed + octave * 17) - 1));
    size *= 0.46;
    rate *= 2.07;
  }
  return value;
}
function drawWave(canvas, level, time, colors) {
  const ratio = Math.min(2, devicePixelRatio) || 1;
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const targetW = Math.round(width * ratio);
  const targetH = Math.round(height * ratio);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const context = canvas.getContext("2d");
  if (!colors) {
    const style = getComputedStyle(canvas);
    colors = [
      style.getPropertyValue("--color-ice"),
      style.getPropertyValue("--color-text"),
    ];
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const base = height - 1.5;
  const layers = [
    [colors[0], 0.35, 1.7, 1.12],
    [colors[1], 0.95, 1, 0.85],
  ];
  for (const [color, alpha, pace, stretch] of layers) {
    context.beginPath();
    context.moveTo(0, base);
    for (let x = 0; x <= width; x += 2) {
      const edge = Math.sin((Math.PI * x) / width);
      const peak = ridge((x / width) * 4.5 + time / (900 * pace), 5 + pace * 9);
      context.lineTo(
        x,
        base - edge * (2 + peak * (4 + level * 19) * (height / 26)) * stretch,
      );
    }
    context.lineTo(width, base);
    context.closePath();
    context.globalAlpha = alpha;
    context.fillStyle = color;
    context.fill();
  }
  context.globalAlpha = 1;
}
// Draws only while the canvas is on screen. Levels arrive with the audio.
class Wave {
  constructor(canvas) {
    this.canvas = canvas;
    this.level = this.target = 0;
    this.active = false;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    this.colors = null;
    const refresh = () => {
      this.colors = null;
    };
    matchMedia("(prefers-color-scheme: light)").addEventListener(
      "change",
      refresh,
    );
    document.addEventListener("visibilitychange", () => {
      if (this.active) this.run();
    });
  }
  set(level) {
    this.target = Math.max(0, Math.min(1, level));
  }
  start() {
    this.active = true;
    this.run();
  }
  run() {
    if (!this.active || this.frame || document.hidden) return;
    const step = (time) => {
      this.frame = null;
      if (!this.active || document.hidden) return;
      if (!this.colors) {
        const style = getComputedStyle(this.canvas);
        const ice = style.getPropertyValue("--color-ice").trim();
        const text = style.getPropertyValue("--color-text").trim();
        if (ice && text) this.colors = [ice, text];
      }
      this.level += (this.target - this.level) * 0.22;
      drawWave(this.canvas, this.level, this.still.matches ? 0 : time, this.colors);
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  stop() {
    this.active = false;
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.level = this.target = 0;
  }
}
// Speech sits between about -50 and -15 dB. Map that range to the ridge.
function loudness(bytes) {
  const samples = new Int16Array(bytes.buffer ?? bytes);
  let power = 0;
  for (const sample of samples) power += sample * sample;
  const db = 10 * Math.log10(power / samples.length / 2 ** 30 + 1e-9);
  return Math.max(0, Math.min(1, (db + 52) / 36));
}
if (typeof module !== "undefined") module.exports = { loudness, ridge };
