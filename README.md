# FireJimmy

FireJimmy is the Linux desktop edition of Jimmy AI. It reuses the current [Jimmy AI Web](https://github.com/MiniLightSlime/Jimmy-AI-Web) interface while running local GGUF models through a native [llama.cpp](https://github.com/ggml-org/llama.cpp) server.

## Linux AppImage

The GitHub Actions workflow **Build FireJimmy AppImage** builds an AppImage and uploads it as the `FireJimmy-Linux-AppImage` workflow artifact.

1. Open the repository's **Actions** tab.
2. Select **Build FireJimmy AppImage**.
3. Run the workflow with **Run workflow**, or wait for a build after a desktop-runtime change is pushed to `main`.
4. Download the `.AppImage` from the completed run's artifacts.
5. Make it executable and launch it:

```bash
chmod +x FireJimmy-*.AppImage
./FireJimmy-*.AppImage
```

The AppImage contains FireJimmy, Electron, and a Vulkan-enabled llama.cpp server. It does not bundle AMD's system GPU driver or Vulkan ICD. Install the Vulkan runtime and a compatible GPU driver on the host system to use GPU acceleration; CPU inference remains available. The current build targets 64-bit x86 Linux. AppImage's FUSE runtime may also require `libfuse2` on Debian; if it will not launch, install it with `sudo apt install libfuse2` (package naming may differ on newer Debian releases).

## Models

FireJimmy does not bundle model weights. Download a GGUF model and select it from inside the app. The selected model remains at its chosen location; FireJimmy starts and stops its local inference server as needed.

## Development

The desktop package uses the current `main` branch of Jimmy AI Web at build time. The desktop adapter replaces Wllama with the local llama.cpp OpenAI-compatible HTTP API. The upstream web repository is not modified by this build.

## License

FireJimmy is distributed under GPL-3.0-only. Third-party engine and model licenses remain separate; model weights are not bundled.
