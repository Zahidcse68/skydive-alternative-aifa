const test = require("node:test");
const assert = require("node:assert/strict");
const { Nvidia, nvidiaModels } = require("../app/nvidia");
const { recognize } = require("../app/ai");
const { defaults, slots } = require("../app/providers");

test("NVIDIA provider registers defaults, slots, and recognizes nvapi- keys", () => {
  assert.equal(slots.nvidia, "nvidiaSecret");
  assert.equal(defaults.nvidia, "nvidia/nemotron-3.5-super-vl-120b-a12b");
  assert.equal(Nvidia.endpoint, "https://integrate.api.nvidia.com/v1/chat/completions");
  assert.equal(Nvidia.stream, true);
  assert.deepEqual(recognize("nvapi-test-key-12345"), { service: "NVIDIA" });
});

test("nvidiaModels filters to vision-capable models and sends bearer key", async () => {
  let seenAuth = "";
  const list = await nvidiaModels("nvapi-fake-key", async (_url, opts) => {
    seenAuth = opts.headers.Authorization;
    return {
      ok: true,
      async json() {
        return {
          data: [
            { id: "nvidia/nemotron-3.5-super-vl-120b-a12b" },
            { id: "google/gemma-3-12b-it" },
            { id: "meta/llama-3.1-8b-instruct" },
          ],
        };
      },
    };
  });
  assert.equal(seenAuth, "Bearer nvapi-fake-key");
  assert.deepEqual(list, [
    { id: "google/gemma-3-12b-it" },
    { id: "nvidia/nemotron-3.5-super-vl-120b-a12b" },
  ]);
});
