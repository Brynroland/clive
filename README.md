<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/caedfe70-a0a4-4ff9-bae7-5d02f85db06c

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Session recovery and playout

The app stores settings and workspace state as they change and keeps an IndexedDB
recovery snapshot every 30 minutes. On the next launch, missing settings are restored
from the latest snapshot. Camera/device connections and recordings that were still in
progress cannot be resumed after a crash.

OBS browser-source and playout frames are sent over WebSocket using bounded, compressed
frames so slow clients drop stale frames instead of accumulating playback delay.

In the switcher, CUT and AUTO transition the selected Preview source into PGM. Images
assigned to graphic-overlay buttons remain overlays and are not promoted to full-frame PGM.

Recordings set to Local Folder or Server Folder save directly to that destination. Folder
access is checked before recording; a save failure is reported rather than silently
redirecting the recording to Downloads.
