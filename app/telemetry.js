// Monotonic-timestamp performance telemetry (p50/p95). Zero fake data.
const { performance } = require("node:perf_hooks");

const MAX_SAMPLES = 512;

class Telemetry {
  constructor(maxSamples = MAX_SAMPLES) {
    this.maxSamples = Math.max(16, maxSamples);
    this.metrics = new Map();
    this.counters = new Map();
  }

  now() {
    return performance.now();
  }

  start(name) {
    const t0 = performance.now();
    return () => this.record(name, performance.now() - t0);
  }

  record(name, durationMs) {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    let list = this.metrics.get(name);
    if (!list) {
      list = [];
      this.metrics.set(name, list);
    }
    list.push(durationMs);
    if (list.length > this.maxSamples) {
      list.splice(0, list.length - this.maxSamples);
    }
    return durationMs;
  }

  inc(name, delta = 1) {
    this.counters.set(name, (this.counters.get(name) || 0) + delta);
  }

  percentile(sorted, p) {
    if (!sorted.length) return null;
    const idx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
    );
    return Number(sorted[idx].toFixed(3));
  }

  summary(name) {
    const list = this.metrics.get(name);
    if (!list || !list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    return {
      count: sorted.length,
      min: Number(sorted[0].toFixed(3)),
      p50: this.percentile(sorted, 50),
      p95: this.percentile(sorted, 95),
      max: Number(sorted[sorted.length - 1].toFixed(3)),
      mean: Number((sum / sorted.length).toFixed(3)),
    };
  }

  snapshot() {
    const timings = {};
    for (const key of this.metrics.keys()) {
      timings[key] = this.summary(key);
    }
    const counts = {};
    for (const [k, v] of this.counters.entries()) {
      counts[k] = v;
    }
    return { timings, counts };
  }

  reset() {
    this.metrics.clear();
    this.counters.clear();
  }
}

module.exports = { Telemetry };
