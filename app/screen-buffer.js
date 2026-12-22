// Continuous latest-frame buffer (15-60 FPS, default 30 FPS).
// Keeps only the newest frame in memory (never persists screenshots to disk),
// tracks monotonic timestamps, monitor ID, bounds, DPI scale, frame ID,
// and detects meaningful changes using inexpensive sampled pixel diffs.
const { performance } = require("node:perf_hooks");

class ScreenBuffer {
  /**
   * @param {object} opts
   * @param {number} [opts.fps=30] - Configurable 15-60 FPS
   * @param {number} [opts.diffThreshold=0.025] - Fraction of sampled pixels changed
   * @param {number} [opts.minVisionIntervalMs=250] - Adaptive vision rate limit
   * @param {object} [opts.telemetry]
   */
  constructor({
    fps = 30,
    diffThreshold = 0.025,
    minVisionIntervalMs = 250,
    telemetry,
  } = {}) {
    this.setFps(fps);
    this.diffThreshold = diffThreshold;
    this.minVisionIntervalMs = minVisionIntervalMs;
    this.telemetry = telemetry || null;
    this.active = false;
    this.paused = false;
    this.latest = null;
    this._prevSample = null;
    this._seq = 0;
    this._lastVisionAt = 0;
    this._timer = null;
    this._inFlight = false;
    this._captureFn = null;
    this._onMeaningfulChange = null;
  }

  setFps(fps) {
    const clamped = Math.min(60, Math.max(15, Math.round(Number(fps) || 30)));
    this.fps = clamped;
    this.intervalMs = Math.round(1000 / clamped);
    return this.fps;
  }

  /**
   * Compute inexpensive sampled difference [0..1] between two small Uint8Array/Buffer samples.
   */
  computeDiff(prev, next) {
    if (!prev || !next || prev.length !== next.length || prev.length === 0) {
      return 1;
    }
    const t0 = performance.now();
    let changed = 0;
    const step = Math.max(1, Math.floor(next.length / 256));
    let total = 0;
    for (let i = 0; i < next.length; i += step) {
      total++;
      if (Math.abs(next[i] - prev[i]) > 18) changed++;
    }
    this.telemetry?.record("frame_diff", performance.now() - t0);
    return total ? changed / total : 1;
  }

  /**
   * Push a newly captured frame into the latest-frame buffer (discarding stale frames).
   * @param {object} frame - { data, width, height, monitor_id, bounds, dpi_scale, sample }
   */
  pushFrame(frame) {
    const now = performance.now();
    this._seq += 1;
    const diff = this.computeDiff(this._prevSample, frame.sample);
    if (frame.sample) this._prevSample = frame.sample;

    // Overwrite previous frame: never buffer stale frames for inference.
    this.latest = {
      frame_id: `f-${this._seq}`,
      timestamp_ms: now,
      monitor_id: frame.monitor_id ?? "primary",
      bounds: frame.bounds || { x: 0, y: 0, width: frame.width || 0, height: frame.height || 0 },
      dpi_scale: Number(frame.dpi_scale) || 1,
      width: frame.width || 0,
      height: frame.height || 0,
      data: frame.data,
      diff,
    };

    const meaningful = diff >= this.diffThreshold;
    if (
      meaningful &&
      this._onMeaningfulChange &&
      now - this._lastVisionAt >= this.minVisionIntervalMs
    ) {
      this._lastVisionAt = now;
      try {
        this._onMeaningfulChange(this.latest);
      } catch {}
    }
    return this.latest;
  }

  getLatest(maxAgeMs = 2000) {
    if (!this.latest) return null;
    const age = performance.now() - this.latest.timestamp_ms;
    if (age > maxAgeMs) return null;
    return { ...this.latest, age_ms: age };
  }

  start(captureFn, onMeaningfulChange) {
    this.stop();
    this._captureFn = captureFn;
    this._onMeaningfulChange = onMeaningfulChange || null;
    this.active = true;
    this.paused = false;

    const tick = async () => {
      if (!this.active) return;
      if (!this.paused && !this._inFlight && this._captureFn) {
        this._inFlight = true;
        const t0 = performance.now();
        try {
          const frame = await this._captureFn();
          if (frame && this.active) {
            this.telemetry?.record("capture", performance.now() - t0);
            this.pushFrame(frame);
          }
        } catch {
          this.telemetry?.inc("capture_errors");
        } finally {
          this._inFlight = false;
        }
      }
      if (this.active) {
        this._timer = setTimeout(tick, this.intervalMs);
      }
    };
    this._timer = setTimeout(tick, 0);
  }

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
  }

  stop() {
    this.active = false;
    this.paused = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this.latest = null;
    this._prevSample = null;
    this._captureFn = null;
    this._onMeaningfulChange = null;
  }
}

module.exports = { ScreenBuffer };
