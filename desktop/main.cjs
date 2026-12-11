const { app, BrowserWindow, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { join, dirname } = require("node:path");
const { existsSync } = require("node:fs");
const os = require("node:os");

let mainWindow;
let serverProcess = null;
let serverPort = null;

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
    memoryBytes: os.totalmem(),
    platform: process.platform,
    arch: process.arch
  };
}
ipcMain.on("firejimmy:hardware:sync", event => { event.returnValue = getHardwareInfo(); });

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

async function waitForServer(port, child, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.spawnError) throw new Error("llama-server could not be started: " + child.spawnError.message);
    if (child.exitCode !== null || child.signalCode) throw new Error("llama-server exited before becoming ready.");
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("The local model server did not become ready within two minutes.");
}

ipcMain.handle("firejimmy:model:start", async (_event, options) => {
  if (serverProcess) await stopServer();
  const binary = findServerBinary();
  if (!binary) throw new Error("The bundled llama-server executable is missing.");
  const modelPath = String(options?.modelPath || "");
  if (!modelPath || !existsSync(modelPath)) throw new Error("The selected GGUF file could not be accessed.");
  serverPort = await reservePort();
  const args = [
    "--model", modelPath, "--host", "127.0.0.1", "--port", String(serverPort),
    "--ctx-size", String(Math.max(512, Number(options.n_ctx) || 4096)),
    "--batch-size", String(Math.max(32, Number(options.n_batch) || 256)),
    "--ubatch-size", String(Math.max(16, Number(options.n_ubatch) || 128)),
    "--threads", String(Math.max(1, Number(options.n_threads) || 1)),
    "--cache-type-k", "q8_0", "--cache-type-v", "q8_0",
    "--flash-attn", "on", "--no-webui", "--cors-origins", "null", "--no-cors-credentials", "--n-gpu-layers", options.useGPU === false ? "0" : "999"
  ];
  if (options.useGPU !== false) args.push("--device", "Vulkan0");
  serverProcess = spawn(binary, args, {
    cwd: dirname(binary),
    env: { ...process.env, GGML_BACKEND_PATH: dirname(binary), LD_LIBRARY_PATH: [dirname(binary), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stderr = "";
  serverProcess.stdout.on("data", () => {});
  serverProcess.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-12000); });
  serverProcess.on("error", error => { serverProcess.spawnError = error; stderr = (stderr + error.message).slice(-12000); });
  serverProcess.on("exit", () => { serverPort = null; });
  try {
    await waitForServer(serverPort, serverProcess);
    return { baseUrl: `http://127.0.0.1:${serverPort}`, backend: options.useGPU === false ? "CPU" : "Vulkan" };
  } catch (error) {
    await stopServer();
    throw new Error(error.message + (stderr ? "\n" + stderr.slice(-3000) : ""));
  }
});

ipcMain.handle("firejimmy:model:stop", stopServer);
async function stopServer() {
  const child = serverProcess;
  serverProcess = null;
  serverPort = null;
  if (!child || child.exitCode !== null || child.signalCode !== null) return true;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise(resolve => child.once("exit", resolve)),
    new Promise(resolve => setTimeout(resolve, 4000))
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
  return true;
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
  mainWindow.loadFile(join(__dirname, "..", "Frontend", "dist", "index.html"));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("file://")) return;
    event.preventDefault();
    if (url.startsWith("https://")) shell.openExternal(url);
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("before-quit", () => { if (serverProcess) serverProcess.kill("SIGTERM"); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
