// Wllama-compatible adapter backed by the local llama.cpp HTTP server.
export class Wllama {
  constructor() {
    this.baseUrl = null;
    this.controller = null;
  }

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
  }

  async tokenize(content) {
    this.#assertLoaded();
    const response = await fetch(this.baseUrl + "/tokenize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: String(content), add_special: false })
    });
    if (!response.ok) throw new Error("Local tokenization failed (" + response.status + ").");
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
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: abortSignal
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error("Local inference failed (" + response.status + "): " + detail.slice(0, 1200));
    }
    return this.#readSSE(response.body, abortSignal);
  }

  async *#readSSE(stream, signal) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        if (signal?.aborted) throw new DOMException("Generation stopped.", "AbortError");
        const { value, done } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";
        for (const event of events) {
          for (const line of event.split("\n")) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            const parsed = JSON.parse(data);
            const choice = parsed.choices?.[0];
            if (choice?.delta?.content) yield { content: choice.delta.content };
            if (choice?.finish_reason) yield { stop: choice.finish_reason };
            if (parsed.usage) yield { usage: {
              promptTokens: parsed.usage.prompt_tokens,
              completionTokens: parsed.usage.completion_tokens
            }};
          }
        }
        if (done) break;
      }
    } finally {
      reader.releaseLock();
    }
  }

  async exit() {
    this.baseUrl = null;
    await window.fireJimmyDesktop?.stopModel();
  }

  #assertLoaded() {
    if (!this.baseUrl) throw new Error("Load a GGUF model before generating.");
  }
}
