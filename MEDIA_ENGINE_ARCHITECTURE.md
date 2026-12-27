# Brynetic Switcher — Phase 1 Media Engine Architecture

This document describes the modular broadcast engine introduced in Phase 1 under `server/engine/`. It separates media processing, device enumeration, encoding, recording, streaming, and telemetry from React and Electron's renderer process.

## Module Dependency Overview

| Module | File | Responsibility |
| :--- | :--- | :--- |
| `types` | `server/engine/types.ts` | Shared contracts and data types (zero runtime imports, no circular dependencies). |
| `DeviceManager` | `server/engine/DeviceManager.ts` | Asynchronous cross-platform device discovery (`dshow` on Windows, `v4l2`/`alsa` on Linux, `avfoundation` on macOS) and mode parsing. |
| `VideoFramePipeline` | `server/engine/VideoFramePipeline.ts` | Bounded frame ring buffer with monotonic PTS enforcement, frame sync, and drop-oldest backpressure. |
| `VideoCaptureManager` | `server/engine/VideoCaptureManager.ts` | Real OS video capture process lifecycle, error classification (busy/permission/disconnected/unsupported mode), and single-owner cleanup. |
| `AudioCaptureManager` | `server/engine/AudioCaptureManager.ts` | Dedicated 48 kHz stereo PCM audio capture pipeline with gain/mute state and handle release. |
| `InputManager` | `server/engine/InputManager.ts` | Unified input registry coordinating video and audio capture ownership and lifecycle events. |
| `SceneManager` | `server/engine/SceneManager.ts` | Scene and ordered layer management (transform, scale, crop, opacity, visibility). |
| `PreviewManager` | `server/engine/PreviewManager.ts` | Isolated Preview (next) scene state. |
| `ProgramManager` | `server/engine/ProgramManager.ts` | Live Program scene state with direct CUT and eased FADE transitions without restarting capture/encoding. |
| `VideoCompositor` | `server/engine/VideoCompositor.ts` | Single central compositor (default `1920×1080`, `30 FPS`, `yuv420p`) handling aspect ratios, crop, layering, opacity, and transition blending. |
| `VideoRenderer` | `server/engine/VideoRenderer.ts` | Pluggable renderer backend interface tracking render FPS, render lag, and pixel-format/GPU capabilities. |
| `EncoderManager` | `server/engine/EncoderManager.ts` | Runtime FFmpeg encoder detection (with actual 1-frame hardware probe tests for NVENC/QSV/AMF + libx264) and independent per-output encoder sessions. |
| `RecordingManager` | `server/engine/RecordingManager.ts` | Program recording lifecycle (MP4/MKV), filename sanitization, encoder flush, guaranteed exit, and FFprobe verification. |
| `StreamingManager` | `server/engine/StreamingManager.ts` | Independent live streaming lifecycle (RTMP/RTMPS/SRT) with CBR and 2-second keyframe interval defaults. |
| `PerformanceMonitor` | `server/engine/PerformanceMonitor.ts` | Lightweight async sampler for CPU%, RAM, optional GPU/VRAM (`nvidia-smi`), FPS, dropped frames, lag, camera count, active encoder, and output status. |
| `MediaEngine` | `server/engine/MediaEngine.ts` | Facade orchestrating all 14 modules, event bus, and graceful shutdown. |

## IPC & Security Contract

- Electron renderer has `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
- `electron/preload.cjs` exposes `window.bryneticDesktop.engineInvoke(action, payload)` restricted to an explicit allowlist of actions.
- `electron/main.cjs` validates sender origin (`requireTrustedAppSender`), validates action/payload, and forwards strictly to the embedded local server (`127.0.0.1`) under `/api/engine/*`.
- In web mode, `src/utils/mediaEngineClient.ts` calls `/api/engine/*` directly.

## Native C++ / Windows Migration Path

Because pure Node.js/Electron cannot directly call DirectShow COM APIs, Media Foundation, WASAPI loopback, D3D11 textures, or `libobs` without a compiled Windows native addon:
1. Keep all IPC contracts and `server/engine/*` interfaces unchanged.
2. Add a Windows-built N-API addon (`node-addon-api` + MSVC + Windows SDK) implementing `VideoCaptureBackend` (DirectShow/Media Foundation -> NV12/RGBA GPU texture), `AudioCaptureBackend` (WASAPI), and `VideoRendererBackend` (`d3d11-gpu`).
3. Plug those backends into `VideoCaptureManager`, `AudioCaptureManager`, and `VideoRenderer` behind runtime feature detection.
