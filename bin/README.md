# Optional Bundled FFmpeg for Windows

Place `ffmpeg.exe` (and any companion `.dll` files, if using a shared build) inside this `bin/` folder before running `scripts\build-windows.bat` or `npm run build:win`.

- The Windows installer will automatically bundle `bin/ffmpeg.exe` inside the installed app's `resources\bin\` folder so **recording conversion (MP4/MKV)** and **YouTube / TikTok RTMP streaming** work out of the box without asking the user to install FFmpeg separately.
- If `bin/ffmpeg.exe` is omitted, the app still builds and runs normally, and falls back to any `ffmpeg` installed on the Windows `PATH`.
- GitHub Actions (`.github/workflows/build-windows.yml`) automatically downloads a Windows Essentials build of `ffmpeg.exe` when packaging releases.
