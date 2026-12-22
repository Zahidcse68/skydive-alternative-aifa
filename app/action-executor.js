// Single serialized action executor with bounded queue, CancellationToken,
// emergency preemption, and guaranteed release of held keys/buttons.
const { performance } = require("node:perf_hooks");

class CancellationToken {
  constructor() {
    this.cancelled = false;
    this.reason = "";
    this._listeners = new Set();
  }

  cancel(reason = "Cancelled") {
    if (this.cancelled) return;
    this.cancelled = true;
    this.reason = reason;
    for (const fn of this._listeners) {
      try {
        fn(reason);
      } catch {}
    }
    this._listeners.clear();
  }

  onCancel(fn) {
    if (this.cancelled) {
      try {
        fn(this.reason);
      } catch {}
      return () => {};
    }
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  throwIfCancelled() {
    if (this.cancelled) {
      const err = new Error(this.reason || "Action cancelled");
      err.code = "ACTION_CANCELLED";
      throw err;
    }
  }
}

class ActionExecutor {
  /**
   * @param {object} opts
   * @param {number} [opts.maxQueueSize=16]
   * @param {Function} [opts.onReleaseInputs] - Called on cancel/preempt to release held keys/buttons
   * @param {object} [opts.telemetry]
   */
  constructor({ maxQueueSize = 16, onReleaseInputs, telemetry } = {}) {
    this.maxQueueSize = Math.max(1, maxQueueSize);
    this.onReleaseInputs = onReleaseInputs || null;
    this.telemetry = telemetry || null;
    this.queue = [];
    this.running = null;
    this.paused = false;
    this.pauseReason = "";
    this._draining = false;
  }

  get size() {
    return this.queue.length + (this.running ? 1 : 0);
  }

  enqueue(action, runFn) {
    if (this.queue.length >= this.maxQueueSize) {
      return Promise.reject(
        Object.assign(new Error("Action queue is full; dropping stale action."), {
          code: "QUEUE_FULL",
        }),
      );
    }
    const token = new CancellationToken();
    return new Promise((resolve, reject) => {
      this.queue.push({ action, runFn, token, resolve, reject });
      this._drain();
    });
  }

  pause(reason = "Paused") {
    this.paused = true;
    this.pauseReason = reason;
    if (this.running) {
      this.running.token.cancel(reason);
    }
    this._releaseInputs();
  }

  resume() {
    this.paused = false;
    this.pauseReason = "";
    this._drain();
  }

  /**
   * Preempt and cancel all pending and in-flight actions immediately.
   * Returns elapsed preemption time in ms.
   */
  emergencyStop(reason = "Emergency stop") {
    const t0 = performance.now();
    this.paused = false;
    this.pauseReason = "";
    if (this.running) {
      this.running.token.cancel(reason);
    }
    while (this.queue.length) {
      const item = this.queue.shift();
      item.token.cancel(reason);
      item.reject(Object.assign(new Error(reason), { code: "ACTION_CANCELLED" }));
    }
    this._releaseInputs();
    const elapsed = performance.now() - t0;
    this.telemetry?.record("emergency_stop", elapsed);
    return elapsed;
  }

  _releaseInputs() {
    try {
      this.onReleaseInputs?.();
    } catch {}
  }

  async _drain() {
    if (this._draining || this.paused) return;
    this._draining = true;
    try {
      while (this.queue.length && !this.paused) {
        const item = this.queue.shift();
        this.running = item;
        const t0 = performance.now();
        try {
          item.token.throwIfCancelled();
          const result = await item.runFn(item.token);
          this.telemetry?.record("dispatch", performance.now() - t0);
          item.resolve(result);
        } catch (err) {
          if (item.token.cancelled) this._releaseInputs();
          item.reject(err);
        } finally {
          this.running = null;
        }
      }
    } finally {
      this._draining = false;
    }
  }
}

module.exports = { CancellationToken, ActionExecutor };
