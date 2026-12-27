export {};

declare global {
  interface Window {
    bryneticDesktop?: {
      isDesktop: boolean;
      openOutputWindow: (mode: 'pgm' | 'projector' | 'overlays' | 'clean') => Promise<boolean>;
      openRecordingsFolder: () => Promise<boolean>;
      chooseRecordingFolder: () => Promise<{ name: string } | null>;
      getRecordingFolderName: () => Promise<string | null>;
      saveRecordingFile: (fileName: string, data: Uint8Array) => Promise<boolean>;
      getDisplayCaptureSources: () => Promise<Array<{ id: string; name: string }>>;
      setDisplayCaptureSource: (sourceId: string | null) => Promise<boolean>;
      getAppInfo: () => Promise<{
        appName: string;
        version: string;
        platform: string;
        recordingsDir: string;
        localOrigin: string;
        ffmpegPath: string;
        ffprobePath?: string;
      }>;
      getTikTokStreamCredentials: () => Promise<{ rtmpUrl: string; streamKey: string }>;
      saveTikTokStreamCredentials: (credentials: {
        rtmpUrl: string;
        streamKey: string;
      }) => Promise<boolean>;
      clearTikTokStreamCredentials: () => Promise<boolean>;
      getPgmRtmpStreamKey: () => Promise<string>;
      savePgmRtmpStreamKey: (streamKey: string) => Promise<boolean>;
      clearPgmRtmpStreamKey: () => Promise<boolean>;
      getPgmSrtPassphrase: () => Promise<string>;
      savePgmSrtPassphrase: (passphrase: string) => Promise<boolean>;
      clearPgmSrtPassphrase: () => Promise<boolean>;
    };
  }
}
