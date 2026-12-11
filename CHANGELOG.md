# Changelog

All notable changes to FireJimmy are documented here.

## [v0.1.0] - 2026-12-11

First public release of FireJimmy, the Linux desktop edition of Jimmy AI.

### Added
- Electron desktop application for Linux.
- Native local inference through llama.cpp instead of browser-based Wllama.
- Vulkan-enabled llama.cpp build for compatible Linux GPUs.
- Automatic CPU fallback when Vulkan initialization fails.
- Local GGUF model selection and loading.
- Model-server configuration for context size, CPU threads, batch sizes, KV-cache quantization, and flash attention.
- Desktop preparation step that retrieves and builds the pinned Jimmy Web frontend.
- GitHub Actions workflow to build a Linux x86_64 AppImage.
- Local inference API protected by a per-session random API key.
- Restricted renderer-to-main-process IPC, navigation, and external-link handling.
- Build-time security checks and CI smoke tests.

### Security
- Local llama.cpp server binds only to 127.0.0.1.
- API requests require a per-session bearer token.
- Browser context isolation and sandboxing are enabled; Node integration is disabled.
- Privileged IPC requests validate the trusted application window and main-frame origin.
- Renderer navigation is restricted to the packaged application.

### Validation
- Vulkan-enabled llama.cpp compilation completed in CI.
- Desktop frontend and security checks passed.
- CPU inference through the local llama.cpp server passed, including authenticated and unauthenticated request checks.
- CORS preflight validation passed.
- Packaged AppImage launch smoke test passed under Xvfb.

### Known limitations
- CI validates Vulkan compilation, but does not validate runtime inference on a physical AMD GPU. GPU runtime behavior depends on the host's Vulkan driver and ICD.
- The AppImage targets Linux x86_64. A compatible host Vulkan driver is required for GPU acceleration.
- Some Debian systems may need the `libfuse2` compatibility package to run AppImages.
- CPU fallback is available when Vulkan cannot initialize.

[Unreleased]: https://github.com/MoonlightSlime/FireJimmy-AI/compare/v0.1.0...HEAD
