// Typed Action Contract: validates every desktop action locally, computes
// independent risk (ignoring untrusted model risk labels), checks coordinate
// bounds, foreground window & frame staleness, and rejects unsupported actions.
const { randomUUID } = require("node:crypto");

const SUPPORTED_ACTIONS = new Set([
  "click",
  "double_click",
  "right_click",
  "move",
  "drag",
  "scroll",
  "type_text",
  "key_press",
  "hotkey",
  "invoke_element",
  "set_value",
  "launch_app",
  "focus_window",
  "wait_for",
  "inspect",
  "annotate",
]);

// Map legacy internal action names to canonical contract types.
const ACTION_ALIASES = {
  type: "type_text",
  press: "hotkey",
  open: "launch_app",
  focus: "focus_window",
  key: "key_press",
  wait: "wait_for",
  label: "annotate",
};

const COORDINATE_ACTIONS = new Set([
  "click",
  "double_click",
  "right_click",
  "move",
  "drag",
  "scroll",
]);

const HIGH_RISK_TARGETS =
  /\b(pay|purchase|buy|checkout|transfer|send|delete|remove|erase|format|uninstall|install|submit|publish|confirm|grant|allow|admin|elevate|privilege|password|credential)\b/i;

const CRITICAL_HOTKEYS = /^(?:ctrl\+alt\+delete|alt\+f4|win\+r|meta\+r)$/i;

function canonicalType(rawType) {
  if (typeof rawType !== "string") return null;
  const key = rawType.trim().toLowerCase();
  const mapped = ACTION_ALIASES[key] || key;
  return SUPPORTED_ACTIONS.has(mapped) ? mapped : null;
}

/**
 * Independently calculate risk from action type, target, text and hotkey.
 * Never trusts model-provided `risk`.
 */
function calculateRisk(action) {
  const type = action.type;
  const targetText = [
    action.target?.name,
    action.target?.role,
    action.expected_effect,
    action.app,
    action.text,
  ]
    .filter(Boolean)
    .join(" ");

  if (type === "hotkey" && CRITICAL_HOTKEYS.test(String(action.keys || action.key || ""))) {
    return "high";
  }
  if (type === "launch_app" && /\b(powershell|cmd|terminal|regedit|installer|setup)\b/i.test(targetText)) {
    return "high";
  }
  if (
    ["click", "double_click", "invoke_element", "set_value", "type_text", "key_press"].includes(type) &&
    HIGH_RISK_TARGETS.test(targetText)
  ) {
    return /\b(pay|purchase|buy|transfer|delete|format|uninstall|privilege)\b/i.test(targetText)
      ? "critical"
      : "high";
  }
  if (["type_text", "set_value", "drag", "hotkey", "launch_app"].includes(type)) {
    return "medium";
  }
  return "normal";
}

/**
 * Validate and normalize an action against the current session context.
 * @param {object} raw
 * @param {object} [ctx] - { sessionActive, activeWindowId, latestFrame, bounds, maxFrameAgeMs }
 * @returns {{ ok: true, action: object } | { ok: false, reason: string, code: string }}
 */
function validateAction(raw, ctx = {}) {
  if (!raw || typeof raw !== "object") {
    return { ok: false, code: "INVALID_ACTION", reason: "Action must be an object." };
  }
  if (ctx.sessionActive === false) {
    return { ok: false, code: "SESSION_INACTIVE", reason: "No active session." };
  }

  const type = canonicalType(raw.type || raw.action);
  if (!type) {
    return {
      ok: false,
      code: "UNSUPPORTED_ACTION",
      reason: `Unsupported action type: ${String(raw.type || raw.action || "")}`,
    };
  }

  const target = raw.target && typeof raw.target === "object" ? { ...raw.target } : {};
  if (raw.x !== undefined && target.x === undefined) target.x = raw.x;
  if (raw.y !== undefined && target.y === undefined) target.y = raw.y;
  if (raw.to_x !== undefined && target.to_x === undefined) target.to_x = raw.to_x;
  if (raw.to_y !== undefined && target.to_y === undefined) target.to_y = raw.to_y;
  if (raw.window_id !== undefined && target.window_id === undefined) target.window_id = raw.window_id;
  if (raw.frame_id !== undefined && target.frame_id === undefined) target.frame_id = raw.frame_id;
  if (raw.element_id !== undefined && target.element_id === undefined) target.element_id = raw.element_id;

  // Validate foreground window match when target specifies window_id
  if (target.window_id && ctx.activeWindowId && target.window_id !== ctx.activeWindowId) {
    return {
      ok: false,
      code: "STALE_WINDOW",
      reason: `Target window changed (expected ${target.window_id}, active ${ctx.activeWindowId}).`,
    };
  }

  // Validate frame freshness when target specifies frame_id
  if (target.frame_id && ctx.latestFrame) {
    if (ctx.latestFrame.frame_id && target.frame_id !== ctx.latestFrame.frame_id) {
      return {
        ok: false,
        code: "STALE_FRAME",
        reason: `Target frame ${target.frame_id} is stale (latest ${ctx.latestFrame.frame_id}).`,
      };
    }
    const maxAge = ctx.maxFrameAgeMs ?? 2000;
    if (
      Number.isFinite(ctx.latestFrame.timestamp_ms) &&
      Number.isFinite(ctx.nowMs) &&
      ctx.nowMs - ctx.latestFrame.timestamp_ms > maxAge
    ) {
      return {
        ok: false,
        code: "EXPIRED_FRAME",
        reason: "Latest screen frame is too old; re-observe before acting.",
      };
    }
  }

  // Coordinate & bounds checks
  if (COORDINATE_ACTIONS.has(type)) {
    const x = Number(target.x);
    const y = Number(target.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return {
        ok: false,
        code: "MISSING_COORDINATES",
        reason: `${type} requires finite target x, y coordinates.`,
      };
    }
    if (ctx.bounds) {
      const { x: bx = 0, y: by = 0, width, height } = ctx.bounds;
      if (
        Number.isFinite(width) &&
        Number.isFinite(height) &&
        (x < bx || y < by || x > bx + width || y > by + height)
      ) {
        return {
          ok: false,
          code: "OUT_OF_BOUNDS",
          reason: `Coordinates (${x}, ${y}) are outside screen bounds.`,
        };
      }
    }
    target.x = x;
    target.y = y;

    if (type === "drag") {
      const tx = Number(target.to_x);
      const ty = Number(target.to_y);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
        return {
          ok: false,
          code: "MISSING_DRAG_TARGET",
          reason: "drag requires finite to_x and to_y coordinates.",
        };
      }
      target.to_x = tx;
      target.to_y = ty;
    }
  }

  // Type-specific argument validation
  if ((type === "type_text" || type === "set_value") && typeof raw.text !== "string" && typeof raw.value !== "string") {
    return { ok: false, code: "MISSING_TEXT", reason: `${type} requires text/value string.` };
  }
  if ((type === "key_press" || type === "hotkey") && !String(raw.keys || raw.key || "").trim()) {
    return { ok: false, code: "MISSING_KEY", reason: `${type} requires key/keys.` };
  }
  if (type === "invoke_element" && !target.element_id && !target.name) {
    return { ok: false, code: "MISSING_ELEMENT", reason: "invoke_element requires element_id or target name." };
  }
  if (type === "launch_app" && !String(raw.app || raw.name || target.name || "").trim()) {
    return { ok: false, code: "MISSING_APP", reason: "launch_app requires app name." };
  }

  const timeoutRaw = Number(raw.timeout_ms);
  const timeout_ms = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.min(timeoutRaw, 30000) : 3000;

  const normalized = {
    action_id: String(raw.action_id || randomUUID()),
    type,
    target,
    text: raw.text ?? raw.value,
    keys: raw.keys ?? raw.key,
    direction: raw.direction,
    amount: raw.amount,
    app: raw.app ?? raw.name,
    expected_effect: typeof raw.expected_effect === "string" ? raw.expected_effect : "",
    timeout_ms,
  };
  normalized.risk = calculateRisk(normalized);

  return { ok: true, action: normalized };
}

module.exports = {
  SUPPORTED_ACTIONS,
  canonicalType,
  calculateRisk,
  validateAction,
};
