import { readFile, writeFile } from "node:fs/promises";

const mainPath = new URL("../Frontend/src/main.js", import.meta.url);
let main = await readFile(mainPath, "utf8");
const original = 'import { Wllama } from "@wllama/wllama";';
if (!main.includes(original)) throw new Error("Could not find the expected Jimmy Wllama import; upstream source may have changed.");
main = main.replace(original, 'import { Wllama } from "../../desktop/engine-adapter.js";');
await writeFile(mainPath, main);

const htmlPath = new URL("../Frontend/index.html", import.meta.url);
let html = await readFile(htmlPath, "utf8");
html = html.replace("Use GPU acceleration (WebGPU)", "Use GPU acceleration (Vulkan)");
html = html.replace("WebGPU is optional and disabled by default.", "Vulkan acceleration uses your system GPU driver. Restart FireJimmy after changing it.");
html = html.replace("Your browser controls file access; Jimmy can't open Downloads automatically.", "Choose a local GGUF file to load it into FireJimmy.");
html = html.replace("Jimmy", "FireJimmy");
await writeFile(htmlPath, html);
