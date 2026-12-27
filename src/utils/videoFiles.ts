const VIDEO_FILE_EXTENSION =
  /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpeg|mpg|m2v|m2ts|mts|ts|mxf|ogv|ogg|3gp|3g2|vob|dv|asf|hevc|h265|h264)$/i;

export function isSupportedVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_FILE_EXTENSION.test(file.name);
}

export async function normalizeVideoForBrowser(file: File): Promise<File> {
  const probe = document.createElement('video');
  const candidateUrl = URL.createObjectURL(file);
  probe.preload = 'metadata';
  probe.muted = true;
  probe.src = candidateUrl;
  const browserCanPlay = await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (supported: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      probe.removeAttribute('src');
      probe.load();
      resolve(supported);
    };
    const timeoutId = window.setTimeout(() => finish(false), 8000);
    probe.onloadedmetadata = () => finish(probe.videoWidth > 0 && probe.videoHeight > 0);
    probe.onerror = () => finish(false);
  });
  URL.revokeObjectURL(candidateUrl);
  if (browserCanPlay) return file;

  const response = await fetch('/api/media/normalize', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : 'This video could not be decoded or converted for browser playback.'
    );
  }
  const normalized = await response.blob();
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'video';
  return new File([normalized], `${baseName}-browser.mp4`, {
    type: 'video/mp4',
  });
}
