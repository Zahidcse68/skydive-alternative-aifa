// Structured runtime task memory for multi-step autonomous execution.
// Keeps continuity across app/tab switches and detects repeating action loops.
const MAX_HISTORY = 40;

class TaskMemory {
  constructor() {
    this.reset();
  }

  reset() {
    this.originalRequest = "";
    this.objective = "";
    this.completedSteps = [];
    this.pendingSteps = [];
    this.currentApp = "";
    this.currentTab = "";
    this.currentUrl = "";
    this.lastSuccess = null;
    this.lastFailure = null;
    this.focusedElement = null;
    this.filePaths = [];
    this.generatedContent = [];
    this.recentSignatures = [];
    this.startedAt = 0;
  }

  start(request) {
    this.reset();
    this.originalRequest = String(request || "").trim();
    this.objective = this.originalRequest;
    this.startedAt = Date.now();
  }

  recordSuccess(step, detail = "") {
    const entry = {
      step: String(step || ""),
      detail: String(detail || ""),
      at: Date.now(),
    };
    this.lastSuccess = entry;
    this.completedSteps.push(entry);
    if (this.completedSteps.length > MAX_HISTORY) {
      this.completedSteps.splice(0, this.completedSteps.length - MAX_HISTORY);
    }
  }

  recordFailure(step, reason = "") {
    this.lastFailure = {
      step: String(step || ""),
      reason: String(reason || ""),
      at: Date.now(),
    };
  }

  /**
   * Track recent action signatures to prevent infinite identical retry loops.
   * Returns true if the exact same signature was seen `limit` times in a row.
   */
  recordSignature(signature, limit = 3) {
    const key = String(signature || "");
    if (!key) return false;
    this.recentSignatures.push(key);
    if (this.recentSignatures.length > 12) {
      this.recentSignatures.splice(0, this.recentSignatures.length - 12);
    }
    if (this.recentSignatures.length < limit) return false;
    const tail = this.recentSignatures.slice(-limit);
    return tail.every((s) => s === key);
  }

  setContext({ app, tab, url, focusedElement } = {}) {
    if (app !== undefined) this.currentApp = String(app);
    if (tab !== undefined) this.currentTab = String(tab);
    if (url !== undefined) this.currentUrl = String(url);
    if (focusedElement !== undefined) this.focusedElement = focusedElement;
  }

  summary() {
    return {
      originalRequest: this.originalRequest,
      objective: this.objective,
      completedCount: this.completedSteps.length,
      pendingCount: this.pendingSteps.length,
      currentApp: this.currentApp,
      currentTab: this.currentTab,
      lastSuccess: this.lastSuccess,
      lastFailure: this.lastFailure,
    };
  }
}

module.exports = { TaskMemory };
