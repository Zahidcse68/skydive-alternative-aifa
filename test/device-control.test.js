const test = require("node:test");
const assert = require("node:assert/strict");
const { parseDeviceCommand } = require("../app/device-control");

test("parses volume commands in English and Hinglish", () => {
  assert.deepEqual(parseDeviceCommand("volume up"), { action: "volume_up" });
  assert.deepEqual(parseDeviceCommand("increase volume by 15"), {
    action: "volume_up",
    value: 15,
  });
  assert.deepEqual(parseDeviceCommand("awaaz badhao"), {
    action: "volume_up",
  });
  assert.deepEqual(parseDeviceCommand("volume down"), {
    action: "volume_down",
  });
  assert.deepEqual(parseDeviceCommand("volume kam karo"), {
    action: "volume_down",
  });
  assert.deepEqual(parseDeviceCommand("set volume to 45%"), {
    action: "volume_set",
    value: 45,
  });
  assert.deepEqual(parseDeviceCommand("volume 120"), {
    action: "volume_set",
    value: 100,
  });
  assert.deepEqual(parseDeviceCommand("mute"), { action: "volume_mute" });
  assert.deepEqual(parseDeviceCommand("awaaz band karo"), {
    action: "volume_mute",
  });
  assert.deepEqual(parseDeviceCommand("unmute"), { action: "volume_unmute" });
});

test("parses brightness commands in English and Hinglish", () => {
  assert.deepEqual(parseDeviceCommand("brightness up"), {
    action: "brightness_up",
  });
  assert.deepEqual(parseDeviceCommand("brightness badhao"), {
    action: "brightness_up",
  });
  assert.deepEqual(parseDeviceCommand("brightness down"), {
    action: "brightness_down",
  });
  assert.deepEqual(parseDeviceCommand("roshni kam karo"), {
    action: "brightness_down",
  });
  assert.deepEqual(parseDeviceCommand("set screen brightness to 75%"), {
    action: "brightness_set",
    value: 75,
  });
  assert.deepEqual(parseDeviceCommand("dim the screen"), {
    action: "brightness_set",
    value: 20,
  });
  assert.deepEqual(parseDeviceCommand("full brightness"), {
    action: "brightness_set",
    value: 100,
  });
});

test("ignores negated or unrelated commands", () => {
  assert.equal(parseDeviceCommand("don't mute"), null);
  assert.equal(parseDeviceCommand("volume mat badhao"), null);
  assert.equal(parseDeviceCommand("open chrome"), null);
  assert.equal(parseDeviceCommand("take a screenshot"), null);
});
