const { WhisperGateway } = require("./vercel");
const { validModel } = require("./providers");

const base = "https://integrate.api.nvidia.com/v1";

const VISION_PATTERN =
  /vision|vl|gemma-3|nemotron.*(vl|omni)|pixtral|phi-3\.5-vision|phi-4-multimodal/i;

async function nvidiaModels(key, request = fetch) {
  if (!key) return [];
  const response = await request(base + "/models", {
    headers: { Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("NVIDIA model list unavailable.");
  const { data } = await response.json();
  return (data || [])
    .filter((m) => validModel("nvidia", m?.id) && VISION_PATTERN.test(m.id))
    .map(({ id }) => ({ id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

class Nvidia extends WhisperGateway {
  static stream = true;
  static label = "NVIDIA";
  static endpoint = base + "/chat/completions";
  // Prefer direct, fast text/tool-call output without slow reasoning preamble.
  options() {
    return {
      ...super.options?.(),
      chat_template_kwargs: { enable_thinking: false },
    };
  }
}

module.exports = { Nvidia, nvidiaModels };
