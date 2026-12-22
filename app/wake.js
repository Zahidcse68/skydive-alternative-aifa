const spec = require("./wake.json");

// Pre-index wake prefixes (longest first) and commands for O(1) lookup.
const wakePrefixes = [...spec.wake].sort((a, b) => b.length - a.length);
const commandMap = new Map();
for (const [cmd, phrases] of Object.entries(spec.commands)) {
  for (const phrase of phrases) commandMap.set(phrase, cmd);
}
const normalize = (raw) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[,.!?।"'’“”]+/g, "")
    .replace(/\s+/g, " ");

class Listener {
  until = 0;
  hear(raw, now = Date.now(), requirePrefix = false) {
    let s = normalize(raw);
    const prefix = wakePrefixes.find((p) => s === p || s.startsWith(p + " "));
    if (prefix) s = s.slice(prefix.length).trim();
    const command = commandMap.get(s);
    if (command === "stop") return "stop";
    if (!prefix && (requirePrefix || now >= this.until)) return;
    if (command === "sleep") {
      this.until = 0;
      return command;
    }
    if (!command && (!prefix || s)) return;
    this.until = now + 30000;
    return command || "wake";
  }
  // A phrase heard without enough confidence never runs. Stop still stops.
  // A command said with the wake words is named back, so the person can say
  // it again. Anything else, such as noise near the wake words, is ignored.
  doubt(raw) {
    const s = normalize(raw);
    const prefix = wakePrefixes.find((p) => s.startsWith(p + " "));
    const rest = prefix ? s.slice(prefix.length).trim() : s;
    const command = commandMap.get(rest);
    if (command === "stop") return "stop";
    if (prefix && command) return command;
  }
}
module.exports = { Listener };
