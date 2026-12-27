# Brynetic Church Live — Windows Desktop Setup

This project is ready to package as a native Windows desktop app (`.exe` installer and portable `.exe`). It includes its own local broadcast engine, app icon, multi-monitor projector output support, and optional bundled FFmpeg.

## Option 1: Build on a Windows PC (One-Click)

1. Install **Node.js 20 or newer** from [nodejs.org](https://nodejs.org/).
2. Ensure network access is available during the first packaging run. The build downloads the pinned FFmpeg 9.1 Essentials archive, verifies its SHA-256, and bundles its RTMP/SRT-capable executable and license notices.
3. Double-click **`scripts\build-windows.bat`**.
4. When finished, your installers appear in the **`release\`** folder:
   - `Brynetic Church Live-Setup-1.0.2-x64.exe` (full installer with Desktop & Start Menu shortcuts)
   - `Brynetic Church Live-Portable-1.0.2-x64.exe` (no-install portable executable)

## Option 2: Build Automatically on GitHub

Push this project to GitHub, open the **Actions** tab, select **Build Windows App**, and click **Run workflow**. GitHub will automatically download FFmpeg, build the app, and attach both `.exe` files as downloadable artifacts.

## Desktop Features Included

- **No separate Node.js needed on the church PC** — the installer runs the embedded broadcast server inside Electron's built-in runtime bound locally to `127.0.0.1`.
- **Documents Recordings Folder** — recordings are saved to `Documents\Brynetic Church Live\Recordings` (accessible from **File → Open Recordings Folder**).
- **Recording quality and formats** — choose 1080p, 720p, 480p, or 360p in the Recording dock; landscape (`1920×1080`) and portrait (`1080×1920`) canvases render natively at Full HD. Direct-to-disk recording streams to the embedded server with OBS-grade FFmpeg encoding, live `-stats` telemetry, automatic FFprobe verification, lossless MKV → MP4/MOV remuxing (`-c copy`), and non-destructive recovery for truncated or incomplete files.
- **Dedicated Output Windows** — use the **Outputs** menu (or the **Open** buttons in the top bar's **Output Link** menu):
  - `Ctrl+Shift+P` — **Projector Output (PGM + Overlays)** (auto-fullscreens on your 2nd monitor/projector when connected)
  - `Ctrl+Shift+O` — **Overlays Only (Transparent)**
  - `Ctrl+Shift+C` — **Clean Feed (No Overlays)**
- **Add Input workflow** — **Add Input** is organized by Video, Audio, Graphics, and Advanced. Available types are Camera/Capture Device, Display Capture, Video File, Video Playlist, Microphone/Audio Device, Image, and Image Sequence. The source bar supports search, type/group filters, source renaming, grouping, locking, duplicate references, and ordering. Unsupported adapters are not shown as selectable inputs; Advanced reports when no additional adapters are available.
- **Camera and audio capture** — the Camera/Capture Device workflow enumerates Windows devices exposed through Chromium media devices. **Test Device** opens the selected device and verifies live decoded frames before adding it; the negotiated resolution and frame rate are displayed. Camera sessions are shared by device ID and released when a source is removed or a test is cancelled. The browser API uses the device default mode; native DirectShow/Media Foundation mode enumeration and per-driver crossbar/color controls are not integrated. Microphones and other Windows recording devices are opened through `getUserMedia` and routed into the existing Audio Mixer, where live meters and channel controls are available.
- **Input persistence** — video files, still images, image-sequence uploads, and playlists are stored in IndexedDB and restored with the workspace. Camera device IDs and input ordering are saved in the workspace; devices are reconnected asynchronously on restore. NDI/RTSP network cameras, capture-card vendor SDKs, system audio loopback, and the other advanced adapters are not integrated in this build.
- **Per-input color grading** — select an input and open **Color Grade** to apply a saved, source-specific grade to Preview, Program, clean feed, recordings, and live output. The editor includes Premiere-style Basic Correction, Creative, Curves, Color Wheels, HSL Secondary, and Vignette controls. Import 1D or 3D `.cube` LUTs; the LUT and grade persist with the workspace. Real-time grading requires WebGL 2. The controls follow a familiar Lumetri workflow but use this app's own rendering pipeline, so pixel-for-pixel matching with Adobe Premiere Pro is not guaranteed.
- **Video playlists** — use **Add Input → Video Playlist** to add multiple video files as one source. Reorder or remove clips in the playlist controls, add more clips later, and use **Play with PVW** or **Play with PGM** to route and play the whole queue. Loop repeats the complete queue; mute, volume, seek, speed, previous/next, pause, and restart are available with the selected playlist. Playlist files are stored in IndexedDB and restored when the workspace is reopened. Playback depends on browser-supported codecs; unsupported files show an error rather than silently appearing to play.
- **PGM Output Dashboard** — open **PGM Output** from the footer menu to send the live Program canvas and mixed master audio through independent FFmpeg RTMP/RTMPS and SRT workers. RTMP stream keys and optional SRT encryption passphrases use Electron `safeStorage` on Windows and are excluded from local storage. SRT defaults to Caller mode, port 9000, 1080p/30 FPS, 8 Mbps video (configurable up to 25 Mbps), 192 Kbps audio, and 200 ms latency. Advanced options include Stream ID and encryption; the panel provides URL copy, a short live-feed test, and OBS receiver instructions.
- **Bundled FFmpeg & FFprobe notices** — Windows packages include FFmpeg & FFprobe 9.1 Essentials (GPLv3) with license and build/source metadata under `resources\bin`. Review FFmpeg and bundled-library licensing before redistributing the installer.
- **Native output prerequisites** — this build does not install a virtual camera/audio driver, NDI or Spout2 SDK integration, or SDI/HDMI hardware support. Those outputs are reported as unavailable rather than simulated.
- **Cross-platform builds** — run `npm run desktop:build` to compile both the frontend (`dist/`) and embedded server (`dist-electron/server.cjs`), `npm run desktop:preview` to launch Electron locally, `npm run build:mac` on macOS for `.dmg`/`.zip`, or `npm run build:linux` on Linux for `AppImage`/`.deb`.
- **Optional Credentials (TikTok / Gemini)** — secrets are never baked into the installer. On the Windows PC, open **File → Open Settings Folder (.env)** and create a `.env` file with any optional keys (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `GEMINI_API_KEY`). For TikTok, use the **Client Key** as `TIKTOK_CLIENT_KEY` and the **Client Secret** as `TIKTOK_CLIENT_SECRET`; these are read by the local server and are not sent to the browser.
- **TikTok Desktop Login Kit** — in TikTok for Developers, select the **Desktop** platform, add **Login Kit**, enable the `user.info.basic` scope, and register the localhost redirect pattern shown in **Stream Setup → TikTok Login Kit Redirect URI** (normally `http://127.0.0.1:*/auth/callback`). The wildcard port is required because the desktop server may select a different available local port. Do not register the random runtime port as a fixed URI.
- **Single-Instance Protection** — opening the shortcut again focuses the running broadcast window instead of launching a duplicate server.
