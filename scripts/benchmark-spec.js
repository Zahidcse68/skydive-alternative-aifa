// Real local benchmark for AIFA spec components (no fake telemetry).
const { performance } = require("node:perf_hooks");
const { Telemetry } = require("../app/telemetry");
const { validateAction } = require("../app/action-contract");
const { ActionExecutor } = require("../app/action-executor");
const { ScreenBuffer } = require("../app/screen-buffer");

async function main() {
  const telemetry = new Telemetry(500);
  const buf = new ScreenBuffer({ fps: 30, telemetry });
  const exec = new ActionExecutor({ maxQueueSize: 32, telemetry });

  const sA = new Uint8Array(1024).fill(32);
  const sB = new Uint8Array(1024).fill(96);

  // 1. Frame diff + buffer push (200 iterations)
  for (let i = 0; i < 200; i++) {
    const t0 = performance.now();
    buf.pushFrame({
      width: 1920,
      height: 1080,
      dpi_scale: 1,
      sample: i % 2 === 0 ? sA : sB,
      data: null,
    });
    telemetry.record("frame_push", performance.now() - t0);
  }

  // 2. Action contract validation (200 iterations)
  const latest = buf.getLatest();
  for (let i = 0; i < 200; i++) {
    const t0 = performance.now();
    validateAction(
      { type: "click", target: { frame_id: latest.frame_id, x: 500, y: 400 } },
      {
        sessionActive: true,
        latestFrame: latest,
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      },
    );
    telemetry.record("validate_action", performance.now() - t0);
  }

  // 3. Serialized executor dispatch + emergency stop (50 iterations)
  for (let i = 0; i < 50; i++) {
    await exec.enqueue({ type: "move" }, async () => true);
  }
  for (let i = 0; i < 20; i++) {
    exec.enqueue({ type: "click" }, () => new Promise(() => {})).catch(() => {});
    exec.emergencyStop("Benchmark");
  }

  // 4. Native Win32 cursor query (if on Windows)
  if (process.platform === "win32") {
    const driver = require("../app/native");
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      driver.pointerPosition();
      telemetry.record("win32_pointer_pos", performance.now() - t0);
    }
  }

  console.log(
    JSON.stringify(
      {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        results: telemetry.snapshot().timings,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
