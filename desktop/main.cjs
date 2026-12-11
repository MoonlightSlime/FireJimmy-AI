const { app, BrowserWindow, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { join, dirname, isAbsolute } = require("node:path");
const { existsSync, statSync } = require("node:fs");
const { pathToFileURL } = require("node:url");
const { randomBytes } = require("node:crypto");
const os = require("node:os");
const { isTrustedAppNavigation, isTrustedIpcSender } = require("./security.cjs");

let mainWindow;
let serverProcess = null;
let serverPort = null;
const appEntryPath = join(__dirname, "..", "Frontend", "dist", "index.html");
const appEntryUrl = pathToFileURL(appEntryPath).href;

function findServerBinary() {
  const candidates = [
    join(process.resourcesPath, "engine", "llama-server"),
    join(__dirname, "..", "bin", "llama-server"),
    join(app.getAppPath(), "bin", "llama-server")
  ];
  return candidates.find(path => existsSync(path));
}

function getHardwareInfo() {
  return {
    cores: os.availableParallelism?.() || os.cpus().length,
    memoryBytes: os.totalmem()
  };
}

ipcMain.on("firejimmy:hardware:sync", event => {
  if (!isTrustedIpcSender(event, mainWindow, appEntryUrl)) {
    event.returnValue = null;
    return;
  }
  event.returnValue = getHardwareInfo();
});

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(port, child, apiKey, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.spawnError) throw new Error("llama-server could not be started: " + child.spawnError.message);
    if (child.exitCode !== null || child.signalCode) throw new Error("llama-server exited before becoming ready.");
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("The local model server did not become ready within two minutes.");
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    const finish = () => resolve();
    child.once("exit", finish);
    if (child.exitCode !== null || child.signalCode !== null) return finish();
    child.kill("SIGTERM");
    const forceKill = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      finish();
    }, 4000);
    forceKill.unref?.();
  });
}

async function stopServer() {
  const child = serverProcess;
  serverProcess = null;
  serverPort = null;
  await stopChild(child);
  return true;
}

function validateModelOptions(options) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("Invalid model start options.");
  }
  const modelPath = options.modelPath;
  if (typeof modelPath !== "string" || !isAbsolute(modelPath) || !modelPath.toLowerCase().endsWith(".gguf")) {
    throw new Error("Select a valid local GGUF model file.");
  }
  let file;
  try { file = statSync(modelPath); } catch {
    throw new Error("The selected GGUF file could not be accessed.");
  }
  if (!file.isFile()) throw new Error("The selected model path is not a regular file.");
  const bounded = (value, fallback, min, max) => {
    const number = Number(value);
    return Math.min(max, Math.max(min, Number.isFinite(number) ? Math.floor(number) : fallback));
  };
  return {
    modelPath,
    n_ctx: bounded(options.n_ctx, 4096, 512, 131072),
    n_batch: bounded(options.n_batch, 256, 32, 2048),
    n_ubatch: bounded(options.n_ubatch, 128, 16, 512),
    n_threads: bounded(options.n_threads, 1, 1, getHardwareInfo().cores),
    useGPU: options.useGPU !== false
  };
}

async function launchServer(binary, options, useGPU) {
  const port = await reservePort();
  const apiKey = randomBytes(32).toString("hex");
  const args = [
    "--model", options.modelPath, "--host", "127.0.0.1", "--port", String(port),
    "--ctx-size", String(options.n_ctx),
    "--batch-size", String(options.n_batch),
    "--ubatch-size", String(options.n_ubatch),
    "--threads", String(options.n_threads),
    "--cache-type-k", "q8_0", "--cache-type-v", "q8_0",
    // The app is loaded from file:// (Origin: null). Allow CORS at the loopback server,\n    // while keeping every API route protected by the per-session bearer key.\n    // The server binds only to 127.0.0.1 and does not enable credentialed CORS.\n    "--flash-attn", "on", "--no-webui", "--cors-origins", "*", "--cors-headers", "Authorization,Content-Type", "--no-cors-credentials",
    "--n-gpu-layers", useGPU ? "999" : "0"
  ];
  if (useGPU) args.push("--device", "Vulkan0");
  const child = spawn(binary, args, {
    cwd: dirname(binary),
    env: {
      ...process.env,
      GGML_BACKEND_PATH: dirname(binary),
      LLAMA_API_KEY: apiKey,
      LD_LIBRARY_PATH: [dirname(binary), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":")
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stderr = "";
  child.stdout.on("data", () => {});
  child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-12000); });
  child.on("error", error => { child.spawnError = error; stderr = (stderr + error.message).slice(-12000); });
  try {
    await waitForServer(port, child, apiKey);
    return { child, port, apiKey, backend: useGPU ? "Vulkan" : "CPU" };
  } catch (error) {
    await stopChild(child);
    throw new Error(error.message + (stderr ? "\n" + stderr.slice(-3000) : ""));
  }
}

ipcMain.handle("firejimmy:model:start", async (event, rawOptions) => {
  if (!isTrustedIpcSender(event, mainWindow, appEntryUrl)) {
    throw new Error("Blocked model request from an untrusted application frame.");
  }
  const options = validateModelOptions(rawOptions);
  if (serverProcess) await stopServer();
  const binary = findServerBinary();
  if (!binary) throw new Error("The bundled llama-server executable is missing.");

  try {
    const result = await launchServer(binary, options, options.useGPU);
    serverProcess = result.child;
    serverPort = result.port;
    return { baseUrl: `http://127.0.0.1:${serverPort}`, apiKey: result.apiKey, backend: result.backend };
  } catch (gpuError) {
    if (!options.useGPU) throw gpuError;
    const fallback = await launchServer(binary, options, false);
    serverProcess = fallback.child;
    serverPort = fallback.port;
    return {
      baseUrl: `http://127.0.0.1:${serverPort}`,
      apiKey: fallback.apiKey,
      backend: "CPU",
      fallbackReason: "Vulkan initialization failed; CPU inference was started instead."
    };
  }
});

ipcMain.handle("firejimmy:model:stop", async event => {
  if (!isTrustedIpcSender(event, mainWindow, appEntryUrl)) {
    throw new Error("Blocked model-stop request from an untrusted application frame.");
  }
  return stopServer();
});

function handleNavigation(event, url) {
  if (isTrustedAppNavigation(url, appEntryUrl)) return;
  event.preventDefault();
  if (url.startsWith("https://")) shell.openExternal(url);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280, height: 850, minWidth: 760, minHeight: 600,
    backgroundColor: "#080d16", title: "FireJimmy",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  mainWindow.webContents.on("will-navigate", handleNavigation);
  mainWindow.webContents.on("will-redirect", handleNavigation);
  mainWindow.webContents.on("will-attach-webview", event => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.on("closed", () => { mainWindow = null; });
  mainWindow.loadFile(appEntryPath);
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("before-quit", () => { if (serverProcess) serverProcess.kill("SIGTERM"); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
