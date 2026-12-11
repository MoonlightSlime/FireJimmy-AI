// Wllama-compatible adapter backed by the local llama.cpp HTTP server.
export class Wllama {
  constructor() { this.baseUrl = null; this.apiKey = null; }

  setCompat() {}

  async loadModel(files, config = {}) {
    const file = files?.[0];
    const modelPath = window.fireJimmyDesktop?.getPathForFile(file);
    if (!modelPath) throw new Error("FireJimmy could not obtain the local path of this GGUF file.");
    const hardware = await window.fireJimmyDesktop.hardwareInfo();
    const result = await window.fireJimmyDesktop.startModel({
      modelPath,
      ...config,
      n_threads: config.n_threads || hardware.cores,
      useGPU: config.n_gpu_layers !== 0
    });
    this.baseUrl = result.baseUrl;
    this.apiKey = result.apiKey;
    this.backend = String(result.backend || "CPU").toLowerCase();
    this.fallbackReason = result.fallbackReason || null;
  }

  async tokenize(content) {
    this.#assertLoaded();
    const response = await fetch(this.baseUrl + "/tokenize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ content: String(content), parse_special: false })
    });
    if (!response.ok) {\n      const detail = await response.text().catch(() => "");\n      throw new Error("Local tokenization failed (" + response.status + "): " + detail.slice(0, 1200));\n    }
    const data = await response.json();
    return Array.isArray(data.tokens) ? data.tokens : [];
  }

  async createChatCompletion(options = {}) {
    this.#assertLoaded();
    const { abortSignal, ...request } = options;
    const body = {
      ...request,
      repeat_penalty: request.penalty_repeat ?? request.repeat_penalty,
      stream: true
    };
    delete body.penalty_repeat;
    const response = await fetch(this.baseUrl + "/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
      signal: abortSignal
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error("Local inference failed (" + response.status + "): " + detail.slice(0, 1200));
    }
    return this.#readSSE(response.body);
  }

  async *#readSSE(stream) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() || "";
        for (const event of events) {
          for (const line of event.split(/\r?\n/)) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            yield JSON.parse(data);
          }
        }
        if (done) break;
      }
      if (buffer.startsWith("data:")) {
        const data = buffer.slice(5).trim();
        if (data && data !== "[DONE]") yield JSON.parse(data);
      }
    } finally {
      reader.releaseLock();
    }
  }

  async exit() {
    this.baseUrl = null;
    this.apiKey = null;
    await window.fireJimmyDesktop?.stopModel();
  }

  #assertLoaded() {
    if (!this.baseUrl || !this.apiKey) throw new Error("Load a GGUF model before generating.");
  }
}
