type CameraSession = {
  stream?: MediaStream;
  pending?: Promise<MediaStream>;
};

const cameraSessions = new Map<string, CameraSession>();
const CAMERA_OPEN_TIMEOUT_MS = 15000;

function isStreamLive(stream: MediaStream | undefined): stream is MediaStream {
  return Boolean(
    stream?.getVideoTracks().some((track) => track.readyState === 'live')
  );
}

function removeSession(session: CameraSession) {
  for (const [deviceId, current] of cameraSessions) {
    if (current === session) cameraSessions.delete(deviceId);
  }
}

export async function openCameraCapture(
  deviceId: string | undefined,
  video: MediaTrackConstraints
): Promise<MediaStream> {
  const key = deviceId || 'default';
  const existing = cameraSessions.get(key);
  if (existing?.pending) return existing.pending;
  if (existing && isStreamLive(existing.stream)) return existing.stream;
  if (existing) removeSession(existing);

  const session: CameraSession = {};
  const constraints: MediaStreamConstraints = {
    video: {
      ...video,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
    audio: false,
  };
  const request = navigator.mediaDevices.getUserMedia(constraints);
  let timedOut = false;
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => {
      timedOut = true;
      const error = new Error('The camera did not respond within 15 seconds.');
      error.name = 'CameraOpenTimeoutError';
      reject(error);
    }, CAMERA_OPEN_TIMEOUT_MS);
  });

  session.pending = Promise.race([request, timeout])
    .then((stream) => {
      if (timedOut) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('Camera connection timed out.');
      }

      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((item) => item.stop());
        throw new Error('The selected device opened without a video track.');
      }

      session.stream = stream;
      const actualDeviceId = track.getSettings().deviceId;
      if (actualDeviceId) cameraSessions.set(actualDeviceId, session);
      track.addEventListener('ended', () => removeSession(session), { once: true });
      stream.addEventListener('inactive', () => removeSession(session), { once: true });
      return stream;
    })
    .catch((error: unknown) => {
      removeSession(session);
      throw error;
    })
    .finally(() => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      session.pending = undefined;
    });

  cameraSessions.set(key, session);
  void request.then(
    (stream) => {
      if (timedOut) stream.getTracks().forEach((track) => track.stop());
    },
    () => undefined
  );
  return session.pending;
}
