const test = require("node:test");
const assert = require("node:assert/strict");
const { Telemetry } = require("../app/telemetry");
const {
  SUPPORTED_ACTIONS,
  calculateRisk,
  validateAction,
} = require("../app/action-contract");
const { ActionExecutor } = require("../app/action-executor");
const { ScreenBuffer } = require("../app/screen-buffer");

test("Telemetry computes real p50/p95 and bounds sample memory", () => {
  const t = new Telemetry(20);
  for (let i = 1; i <= 30; i++) t.record("dispatch", i);
  const s = t.summary("dispatch");
  // Bounded to last 20 samples: 11..30
  assert.equal(s.count, 20);
  assert.equal(s.min, 11);
  assert.equal(s.max, 30);
  assert.equal(s.p50, 20);
  assert.equal(s.p95, 29);
});

test("Action contract supports all 16 spec types and rejects unsupported actions", () => {
  assert.equal(SUPPORTED_ACTIONS.size, 16);
  const bad = validateAction({ type: "run_shell", command: "rm -rf /" }, { sessionActive: true });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, "UNSUPPORTED_ACTION");
});

test("Action contract ignores untrusted model risk and calculates risk independently", () => {
  const res = validateAction(
    {
      type: "click",
      target: { x: 200, y: 300, name: "Pay Now" },
      risk: "normal",
    },
    { sessionActive: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  );
  assert.equal(res.ok, true);
  assert.equal(res.action.risk, "critical");
  assert.equal(
    calculateRisk({ type: "click", target: { name: "Delete File" } }),
    "critical",
  );
});

test("Action contract rejects stale window, stale frame, and out-of-bounds targets", () => {
  const staleWin = validateAction(
    { type: "click", target: { window_id: "win-1", x: 100, y: 100 } },
    { sessionActive: true, activeWindowId: "win-2" },
  );
  assert.equal(staleWin.ok, false);
  assert.equal(staleWin.code, "STALE_WINDOW");

  const staleFrame = validateAction(
    { type: "click", target: { frame_id: "f-1", x: 100, y: 100 } },
    { sessionActive: true, latestFrame: { frame_id: "f-2", timestamp_ms: 100 }, nowMs: 120 },
  );
  assert.equal(staleFrame.ok, false);
  assert.equal(staleFrame.code, "STALE_FRAME");

  const oob = validateAction(
    { type: "click", target: { x: 2500, y: 100 } },
    { sessionActive: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  );
  assert.equal(oob.ok, false);
  assert.equal(oob.code, "OUT_OF_BOUNDS");
});

test("ActionExecutor serializes actions and emergencyStop preempts & releases inputs", async () => {
  let released = 0;
  const telemetry = new Telemetry();
  const exec = new ActionExecutor({
    maxQueueSize: 4,
    telemetry,
    onReleaseInputs: () => released++,
  });

  const order = [];
  const p1 = exec.enqueue({ type: "move" }, async () => {
    order.push("start-1");
    await new Promise((r) => setTimeout(r, 15));
    order.push("end-1");
    return 1;
  });
  const p2 = exec.enqueue({ type: "click" }, async () => {
    order.push("start-2");
    order.push("end-2");
    return 2;
  });

  assert.deepEqual(await Promise.all([p1, p2]), [1, 2]);
  assert.deepEqual(order, ["start-1", "end-1", "start-2", "end-2"]);

  // Now test emergencyStop preemption
  let cancelledInFlight = false;
  const p3 = exec.enqueue({ type: "drag" }, async (token) => {
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, 500);
      token.onCancel(() => {
        cancelledInFlight = true;
        clearTimeout(t);
        reject(Object.assign(new Error("Stopped"), { code: "ACTION_CANCELLED" }));
      });
    });
  });
  const p4 = exec.enqueue({ type: "click" }, async () => "never");

  const stopMs = exec.emergencyStop("Hotkey");
  assert.ok(stopMs < 150, `Expected emergency stop <150ms, got ${stopMs}`);
  assert.equal(cancelledInFlight, true);
  assert.ok(released >= 1);
  await assert.rejects(p3, { code: "ACTION_CANCELLED" });
  await assert.rejects(p4, { code: "ACTION_CANCELLED" });
});

test("ScreenBuffer keeps only latest frame, clamps FPS 15-60, and gates on diff", () => {
  const telemetry = new Telemetry();
  const buf = new ScreenBuffer({ fps: 30, diffThreshold: 0.1, minVisionIntervalMs: 0, telemetry });
  assert.equal(buf.fps, 30);
  assert.equal(buf.setFps(120), 60);
  assert.equal(buf.setFps(5), 15);

  const visionEvents = [];
  buf._onMeaningfulChange = (f) => visionEvents.push(f.frame_id);

  const s1 = new Uint8Array(256).fill(10);
  const s2 = new Uint8Array(256).fill(10);
  const s3 = new Uint8Array(256).fill(200);

  const f1 = buf.pushFrame({ width: 1920, height: 1080, dpi_scale: 1.25, sample: s1, data: "a" });
  const f2 = buf.pushFrame({ width: 1920, height: 1080, dpi_scale: 1.25, sample: s2, data: "b" });
  const f3 = buf.pushFrame({ width: 1920, height: 1080, dpi_scale: 1.25, sample: s3, data: "c" });

  assert.equal(buf.getLatest().frame_id, f3.frame_id);
  assert.equal(buf.getLatest().dpi_scale, 1.25);
  assert.deepEqual(visionEvents, [f1.frame_id, f3.frame_id]);

  buf.stop();
  assert.equal(buf.getLatest(), null);
});

test("TaskMemory tracks multi-step context and detects duplicate action loops", () => {
  const { TaskMemory } = require("../app/task-memory");
  const mem = new TaskMemory();
  mem.start("Open Google Flow and create a video");
  mem.setContext({ app: "Chrome", tab: "Google Flow", url: "https://labs.google/fx/tools/flow" });
  mem.recordSuccess("open", "Opened Chrome");
  mem.recordSuccess("click", "Clicked New project");

  assert.equal(mem.summary().completedCount, 2);
  assert.equal(mem.summary().currentTab, "Google Flow");
  assert.equal(mem.recordSignature("click:100,200", 3), false);
  assert.equal(mem.recordSignature("click:100,200", 3), false);
  assert.equal(mem.recordSignature("click:100,200", 3), true);

  mem.reset();
  assert.equal(mem.summary().completedCount, 0);
  assert.equal(mem.summary().originalRequest, "");
});
