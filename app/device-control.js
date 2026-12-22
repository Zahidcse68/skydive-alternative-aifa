const path = require("node:path");
const { spawn } = require("node:child_process");
const readline = require("node:readline");

const scriptPath = () =>
  path
    .join(__dirname, "device-control.ps1")
    .replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep);

let worker = null;
let readyPromise = null;
let queue = Promise.resolve();
let idleTimer = null;

function stopWorker() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (worker) {
    worker.kill();
    worker = null;
  }
  readyPromise = null;
}

function ensureWorker() {
  if (worker && readyPromise) return readyPromise;
  const { SystemRoot, PATH } = process.env;
  const ps = path.join(
    SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const child = (worker = spawn(
    ps,
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      scriptPath(),
      "-Server",
    ],
    {
      env: { SystemRoot, PATH },
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    },
  ));
  child.unref();
  const rl = readline.createInterface({ input: child.stdout });
  let pendingResolve = null;
  let pendingReject = null;

  readyPromise = new Promise((resolve, reject) => {
    const onLine = (line) => {
      if (line === "READY") {
        resolve({ child, rl, send: sendReq });
        return;
      }
      if (pendingResolve) {
        const res = pendingResolve;
        const rej = pendingReject;
        pendingResolve = pendingReject = null;
        try {
          const parsed = JSON.parse(line);
          if (parsed.ok) res(parsed.message || "Done.");
          else rej(Error(parsed.error || "Device control failed."));
        } catch {
          rej(Error("Invalid device worker response."));
        }
      }
    };
    function sendReq(cmd) {
      return new Promise((res, rej) => {
        if (worker !== child || child.killed)
          return rej(Error("Device worker unavailable."));
        pendingResolve = res;
        pendingReject = rej;
        const timer = setTimeout(() => {
          if (pendingReject === rej) {
            pendingResolve = pendingReject = null;
            stopWorker();
            rej(Error("Device command timed out."));
          }
        }, 6000);
        const wrap = (fn) => (v) => {
          clearTimeout(timer);
          fn(v);
        };
        pendingResolve = wrap(res);
        pendingReject = wrap(rej);
        child.stdin.write(JSON.stringify(cmd) + "\n");
      });
    }
    rl.on("line", onLine);
    child.once("error", (err) => {
      if (worker === child) stopWorker();
      if (pendingReject) {
        const rej = pendingReject;
        pendingResolve = pendingReject = null;
        rej(err);
      }
      reject(err);
    });
    child.once("exit", () => {
      rl.close();
      if (worker === child) stopWorker();
      if (pendingReject) {
        const rej = pendingReject;
        pendingResolve = pendingReject = null;
        rej(Error("Device worker exited."));
      }
    });
  });
  return readyPromise;
}

function parseDeviceCommand(raw) {
  if (typeof raw !== "string") return null;
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/[,.!?।"'’“”]+/g, "")
    .replace(/\s+/g, " ");
  if (!text) return null;

  // Negated commands stay out.
  if (/\b(?:don't|do not|never|not|mat|nahi|nahin)\b|मत|नहीं/.test(text))
    return null;

  // Mute / Unmute
  if (
    /^(?:mute(?: the)?(?: volume| sound| audio)?|volume mute(?: karo)?|awaaz band(?: kar(?:o| do))?|sound band(?: kar(?:o| do))?|आवाज़ बंद(?: करो)?)$/.test(
      text,
    )
  )
    return { action: "volume_mute" };

  if (
    /^(?:unmute(?: the)?(?: volume| sound| audio)?|volume unmute(?: karo)?|awaaz chalu(?: kar(?:o| do))?|sound chalu(?: kar(?:o| do))?)$/.test(
      text,
    )
  )
    return { action: "volume_unmute" };

  // Volume set to exact percentage
  const volSet =
    /^(?:(?:set|change|make|keep)(?: the)? )?(?:volume|sound|awaaz|आवाज़)(?: to| ko| par| pe)? (\d{1,3})(?: ?%| percent)?(?: kar(?:o| do))?$/.exec(
      text,
    ) ||
    /^(?:volume|sound|awaaz) (\d{1,3})(?: ?%| percent)?(?: kar(?:o| do))?$/.exec(
      text,
    );
  if (volSet) {
    const value = Math.max(0, Math.min(100, Number(volSet[1])));
    return { action: "volume_set", value };
  }

  if (
    /^(?:full|max|maximum) (?:volume|sound|awaaz)$/.test(text) ||
    /^(?:volume|sound|awaaz) (?:full|max)(?: kar(?:o| do))?$/.test(text)
  )
    return { action: "volume_set", value: 100 };

  // Volume up / down
  const volUpDelta =
    /^(?:increase|raise|turn up|boost) (?:the )?(?:volume|sound|awaaz)(?: by (\d{1,2}))?$/.exec(
      text,
    ) ||
    /^(?:volume|sound|awaaz)(?: up| badhao| badha do| zyada karo| tez karo| बढ़ाओ)(?: (\d{1,2}))?$/.exec(
      text,
    );
  if (volUpDelta)
    return {
      action: "volume_up",
      ...(volUpDelta[1] ? { value: Number(volUpDelta[1]) } : {}),
    };

  const volDownDelta =
    /^(?:decrease|lower|reduce|turn down) (?:the )?(?:volume|sound|awaaz)(?: by (\d{1,2}))?$/.exec(
      text,
    ) ||
    /^(?:volume|sound|awaaz)(?: down| kam karo| kam kar do| dheema karo| कम करो)(?: (\d{1,2}))?$/.exec(
      text,
    );
  if (volDownDelta)
    return {
      action: "volume_down",
      ...(volDownDelta[1] ? { value: Number(volDownDelta[1]) } : {}),
    };

  // Brightness set to exact percentage
  const brightSet =
    /^(?:(?:set|change|make|keep)(?: the| screen)? )?(?:brightness|roshni|रोशनी)(?: to| ko| par| pe)? (\d{1,3})(?: ?%| percent)?(?: kar(?:o| do))?$/.exec(
      text,
    );
  if (brightSet) {
    const value = Math.max(0, Math.min(100, Number(brightSet[1])));
    return { action: "brightness_set", value };
  }

  if (
    /^(?:full|max|maximum) (?:screen )?(?:brightness|roshni)$/.test(text) ||
    /^(?:brightness|roshni) (?:full|max)(?: kar(?:o| do))?$/.test(text)
  )
    return { action: "brightness_set", value: 100 };

  if (/^(?:dim(?: the)? screen|minimum brightness)$/.test(text))
    return { action: "brightness_set", value: 20 };

  // Brightness up / down
  const brightUp =
    /^(?:increase|raise|turn up) (?:the |screen )?(?:brightness|roshni)(?: by (\d{1,2}))?$/.exec(
      text,
    ) ||
    /^(?:screen )?(?:brightness|roshni)(?: up| badhao| badha do| zyada karo| बढ़ाओ)(?: (\d{1,2}))?$/.exec(
      text,
    );
  if (brightUp)
    return {
      action: "brightness_up",
      ...(brightUp[1] ? { value: Number(brightUp[1]) } : {}),
    };

  const brightDown =
    /^(?:decrease|lower|reduce|turn down) (?:the |screen )?(?:brightness|roshni)(?: by (\d{1,2}))?$/.exec(
      text,
    ) ||
    /^(?:screen )?(?:brightness|roshni)(?: down| kam karo| kam kar do| कम करो)(?: (\d{1,2}))?$/.exec(
      text,
    );
  if (brightDown)
    return {
      action: "brightness_down",
      ...(brightDown[1] ? { value: Number(brightDown[1]) } : {}),
    };

  return null;
}

function runDeviceCommand(cmd, platform = process.platform) {
  if (platform !== "win32")
    return Promise.reject(
      Error("Volume and brightness script is only available on Windows."),
    );
  const run = async () => {
    clearTimeout(idleTimer);
    const { send } = await ensureWorker();
    const result = await send({
      action: cmd.action,
      ...(typeof cmd.value === "number" ? { value: cmd.value } : {}),
    });
    idleTimer = setTimeout(stopWorker, 300000);
    idleTimer.unref?.();
    return result;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

function warmWorker(platform = process.platform) {
  if (platform === "win32") void ensureWorker().catch(() => {});
}

module.exports = { parseDeviceCommand, runDeviceCommand, stopWorker, warmWorker };
