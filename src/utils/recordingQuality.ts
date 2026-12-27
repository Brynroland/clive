import { RecordingFormat, RecordingResolution } from '../types/broadcast';

export const RECORDING_RESOLUTION_OPTIONS: Array<{
  value: RecordingResolution;
  label: string;
  width: number;
  height: number;
  portraitWidth: number;
  portraitHeight: number;
}> = [
  { value: '1920x1080', label: '1080p', width: 1920, height: 1080, portraitWidth: 1080, portraitHeight: 1920 },
  { value: '1280x720', label: '720p', width: 1280, height: 720, portraitWidth: 720, portraitHeight: 1280 },
  { value: '854x480', label: '480p', width: 854, height: 480, portraitWidth: 480, portraitHeight: 854 },
  { value: '640x360', label: '360p', width: 640, height: 360, portraitWidth: 360, portraitHeight: 640 },
];

export function isRecordingResolution(value: unknown): value is RecordingResolution {
  return RECORDING_RESOLUTION_OPTIONS.some((option) => option.value === value);
}

export function getRecordingFormatFromMimeType(mimeType: string): RecordingFormat | null {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes('matroska') || normalized.includes('mkv')) return 'mkv';
  if (normalized.includes('mp4')) return 'mp4';
  if (normalized.includes('webm')) return 'webm';
  return null;
}

export function getRecordingDimensions(
  resolution: RecordingResolution,
  aspectRatio: '16:9' | '9:16'
): { width: number; height: number } {
  const option = RECORDING_RESOLUTION_OPTIONS.find((item) => item.value === resolution);
  if (!option) throw new Error(`Unsupported recording resolution: ${resolution}`);

  return aspectRatio === '9:16'
    ? { width: option.portraitWidth, height: option.portraitHeight }
    : { width: option.width, height: option.height };
}
