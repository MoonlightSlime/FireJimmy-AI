import { readFile, writeFile } from "node:fs/promises";

const mainPath = new URL("../Frontend/src/main.js", import.meta.url);
let main = await readFile(mainPath, "utf8");
const original = 'import { Wllama } from "@wllama/wllama";';
if (!main.includes(original)) throw new Error("Could not find the expected Jimmy Wllama import; upstream source may have changed.");
main = main.replace(original, 'import { Wllama } from "../../desktop/engine-adapter.js";');

const hardwareBlock = `function detectHardwareProfile() {
  const cores = Math.max(1, Number(navigator.hardwareConcurrency) || 2);
  const memory = Number(navigator.deviceMemory);
  const hasMemoryEstimate = Number.isFinite(memory) && memory > 0;
  const multithreadingAvailable = Boolean(window.crossOriginIsolated && typeof SharedArrayBuffer === "function");
  return {
    cores,
    memory: hasMemoryEstimate ? memory : null,
    multithreadingAvailable
  };
}`;
const desktopHardwareBlock = `function detectHardwareProfile() {
  if (window.fireJimmyDesktop) {
    const info = window.fireJimmyHardware || {};
    const cores = Math.max(1, Number(info.cores) || 2);
    const memory = Number(info.memoryBytes) > 0 ? Number(info.memoryBytes) / (1024 ** 3) : null;
    return { cores, memory, multithreadingAvailable: true };
  }
  const cores = Math.max(1, Number(navigator.hardwareConcurrency) || 2);
  const memory = Number(navigator.deviceMemory);
  const hasMemoryEstimate = Number.isFinite(memory) && memory > 0;
  const multithreadingAvailable = Boolean(window.crossOriginIsolated && typeof SharedArrayBuffer === "function");
  return { cores, memory: hasMemoryEstimate ? memory : null, multithreadingAvailable };
}`;
if (!main.includes(hardwareBlock)) throw new Error("Could not locate Jimmy hardware detection block.");
main = main.replace(hardwareBlock, desktopHardwareBlock);

const migrationBlock = `function migrateGpuPreferenceToCpuDefault() {
  try {
    if (localStorage.getItem(GPU_DEFAULT_MIGRATION_KEY) === "complete") return;
    // Existing installs may have saved GPU=true before CPU became the recommended default.
    performanceSettings.useGPU = false;
    localStorage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify(performanceSettings));
    localStorage.setItem(GPU_DEFAULT_MIGRATION_KEY, "complete");
  } catch {
    // Keep this session CPU-only even when browser storage is unavailable.
    performanceSettings.useGPU = false;
  }
}`;
const desktopMigrationBlock = `function migrateGpuPreferenceToCpuDefault() {
  if (window.fireJimmyDesktop) {
    try {
      if (localStorage.getItem(GPU_DEFAULT_MIGRATION_KEY) !== "complete") {
        performanceSettings.useGPU = true;
        localStorage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify(performanceSettings));
        localStorage.setItem(GPU_DEFAULT_MIGRATION_KEY, "complete");
      }
    } catch {
      performanceSettings.useGPU = true;
    }
    return;
  }
  try {
    if (localStorage.getItem(GPU_DEFAULT_MIGRATION_KEY) === "complete") return;
    performanceSettings.useGPU = false;
    localStorage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify(performanceSettings));
    localStorage.setItem(GPU_DEFAULT_MIGRATION_KEY, "complete");
  } catch {
    performanceSettings.useGPU = false;
  }
}`;
if (!main.includes(migrationBlock)) throw new Error("Could not locate GPU preference migration block.");
main = main.replace(migrationBlock, desktopMigrationBlock);

const gpuBlock = `  webGPUAdapterAvailable = false;
  if (!performanceSettings.useGPU) {`;
const desktopGpuBlock = `  webGPUAdapterAvailable = Boolean(window.fireJimmyDesktop && performanceSettings.useGPU);
  if (window.fireJimmyDesktop) {
    addDiagnostic("Vulkan adapter", webGPUAdapterAvailable ? "Native Vulkan engine requested" : "CPU inference selected");
  } else if (!performanceSettings.useGPU) {`;
if (!main.includes(gpuBlock)) throw new Error("Could not locate WebGPU preflight block.");
main = main.replace(gpuBlock, desktopGpuBlock);
main = main.replaceAll("WebGPU requested; Wllama manages supported layer offload, but actual GPU layer use is not reported", "Vulkan acceleration requested through llama.cpp");
main = main.replaceAll("WebGPU requested, but no adapter is available; CPU-only mode will be used", "Vulkan acceleration unavailable; CPU-only mode will be used");
main = main.replaceAll("WebGPU adapter", "GPU adapter");
const wasmStart = '  setLoadStage("Checking WebAssembly builds…");';
const wasmEnd = '  await withinDeadline(wasmPreflightPromise, "WebAssembly checks");';
if (!main.includes(wasmStart) || !main.includes(wasmEnd)) throw new Error("Could not locate WebAssembly preflight section.");
main = main.replace(wasmStart, '  if (window.fireJimmyDesktop) {\n    addDiagnostic("WebAssembly preflight", "Skipped; native llama.cpp backend");\n  } else {\n' + wasmStart);
main = main.replace(wasmEnd, wasmEnd + '\n  }');
const modelLoaderPath = new URL("../Frontend/src/model-loader.js", import.meta.url);
let modelLoader = await readFile(modelLoaderPath, "utf8");
const backendReturn = 'return { engine, config, backend: gpuAttempt ? "webgpu-requested" : "cpu" };';
if (!modelLoader.includes(backendReturn)) throw new Error("Could not locate model loader backend result.");
modelLoader = modelLoader.replace(backendReturn, 'return { engine, config, backend: engine.backend || (gpuAttempt ? "webgpu-requested" : "cpu") };');
await writeFile(modelLoaderPath, modelLoader);

const vulkanStatus = 'modelNote.textContent = (activeRuntimeBackend === "webgpu-requested"';
if (!main.includes(vulkanStatus)) throw new Error("Could not locate runtime status message.");
main = main.replace(vulkanStatus, 'modelNote.textContent = (activeRuntimeBackend === "vulkan"\n      ? "Model loaded locally with the Vulkan backend selected through llama.cpp."\n      : activeRuntimeBackend === "webgpu-requested"');
const vulkanHeader = 'setStatus(activeRuntimeBackend === "webgpu-requested"';
if (!main.includes(vulkanHeader)) throw new Error("Could not locate runtime header status.");
main = main.replace(vulkanHeader, 'setStatus(activeRuntimeBackend === "vulkan"\n      ? "Local model ready · Vulkan"\n      : activeRuntimeBackend === "webgpu-requested"');

const wasmRequirements = `  if (typeof WebAssembly !== "object") throw new Error("WebAssembly is unavailable in this browser.");
  if (!window.JIMMY_WASM_DEFAULT || !window.JIMMY_WASM_COMPAT) {
    throw new Error("The embedded WebAssembly data URLs are missing from this package.");
  }`;
const nativeWasmRequirements = `  if (!window.fireJimmyDesktop) {
    if (typeof WebAssembly !== "object") throw new Error("WebAssembly is unavailable in this browser.");
    if (!window.JIMMY_WASM_DEFAULT || !window.JIMMY_WASM_COMPAT) {
      throw new Error("The embedded WebAssembly data URLs are missing from this package.");
    }
  }`;
if (!main.includes(wasmRequirements)) throw new Error("Could not locate WebAssembly runtime requirements.");
main = main.replace(wasmRequirements, nativeWasmRequirements);

const workerChecks = `  setLoadStage("Testing browser worker support…");
  await withinDeadline(testBlobWorker(), "browser worker checks");
  addDiagnostic("Blob Classic Worker test", "Passed; generic browser capability only, not an end-to-end Wllama worker test");`;
const nativeWorkerChecks = `  if (!window.fireJimmyDesktop) {
    setLoadStage("Testing browser worker support…");
    await withinDeadline(testBlobWorker(), "browser worker checks");
    addDiagnostic("Blob Classic Worker test", "Passed; generic browser capability only, not an end-to-end Wllama worker test");
  } else {
    addDiagnostic("Native engine", "Browser worker checks skipped");
  }`;
if (!main.includes(workerChecks)) throw new Error("Could not locate browser worker checks.");
main = main.replace(workerChecks, nativeWorkerChecks);
main = main.replace('setLoadStage("Starting model runtime…", "Starting local WebAssembly runtime…");', 'setLoadStage("Starting model runtime…", "Starting local llama.cpp runtime…");');


await writeFile(mainPath, main);

const htmlPath = new URL("../Frontend/index.html", import.meta.url);
let html = await readFile(htmlPath, "utf8");
html = html.replace("Use GPU acceleration (WebGPU)", "Use GPU acceleration (Vulkan)");
html = html.replace("WebGPU is optional and disabled by default. Some integrated GPUs can be slower than CPU inference; restart Jimmy after changing it.", "Vulkan acceleration uses your system GPU driver; restart FireJimmy after changing it.");
html = html.replace("Your browser controls file access; Jimmy can't open Downloads automatically.", "Choose a local GGUF file to load it into FireJimmy.");
html = html.replace("<title>Jimmy v%APP_VERSION%</title>", "<title>FireJimmy v%APP_VERSION%</title>");
html = html.replace("<h1>Jimmy ", "<h1>FireJimmy ");
html = html.replace("connect-src 'self' data: blob:;", "connect-src 'self' data: blob: http://127.0.0.1:*;");
html = html.replace("object-src 'none';", "object-src 'none'; frame-src 'none'; child-src 'none';");
html = html.replace("Hello. I'm Jimmy.", "Hello. I'm FireJimmy.");
html = html.replace("Build with Jimmy.", "Build with FireJimmy.");
await writeFile(htmlPath, html);

const hardware = await readFile(new URL("../desktop/preload.cjs", import.meta.url), "utf8");
if (!hardware.includes("hardwareInfo")) throw new Error("Desktop preload bridge is missing hardware information.");
