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
      engineInvoke?: (
        action:
          | 'status'
          | 'performance'
          | 'devices'
          | 'devices:refresh'
          | 'encoders'
          | 'encoders:refresh'
          | 'program:cut'
          | 'program:transition'
          | 'catalog'
          | 'sources'
          | 'sources:create'
          | 'sources:update'
          | 'sources:delete'
          | 'sources:duplicate'
          | 'sources:connect'
          | 'sources:disconnect'
          | 'sources:reconnect'
          | 'sources:reorder'
          | 'audio:status'
          | 'audio:backends'
          | 'audio:channel:create'
          | 'audio:channel:update'
          | 'audio:channel:delete'
          | 'audio:channel:enhance'
          | 'audio:bus:update'
          | 'audio:outputs:update'
          | 'encoding:detectors'
          | 'encoding:detectors:refresh'
          | 'encoding:presets'
          | 'encoding:status'
          | 'encoding:disk'
          | 'encoding:library'
          | 'encoding:select'
          | 'encoding:remux'
          | 'encoding:library:rename'
          | 'encoding:library:delete'
          | 'streaming:status'
          | 'streaming:platforms'
          | 'streaming:profiles'
          | 'streaming:destinations'
          | 'streaming:destination:create'
          | 'streaming:destination:update'
          | 'streaming:destination:duplicate'
          | 'streaming:destination:delete'
          | 'streaming:destination:test'
          | 'streaming:destination:start'
          | 'streaming:destination:stop'
          | 'streaming:destination:reconnect'
          | 'streaming:events'
          | 'streaming:stop-all'
          | 'graphics:status'
          | 'graphics:clear-all'
          | 'graphics:sources'
          | 'graphics:source:create'
          | 'graphics:source:update'
          | 'graphics:source:delete'
          | 'graphics:source:duplicate'
          | 'graphics:source:visibility'
          | 'graphics:lower-third:create'
          | 'graphics:lower-third:update'
          | 'graphics:lower-third:delete'
          | 'graphics:lower-third:trigger'
          | 'graphics:ticker:update'
          | 'graphics:ticker:control'
          | 'graphics:scoreboard:update'
          | 'graphics:scoreboard:control'
          | 'graphics:transition:select'
          | 'graphics:transition:start'
          | 'scenes:status'
          | 'scenes:select'
          | 'scenes:take'
          | 'automation:status'
          | 'automation:pause'
          | 'automation:override:clear'
          | 'automation:macro:run'
          | 'automation:macro:stop',
        payload?: Record<string, unknown>
      ) => Promise<unknown>;
    };
  }
}
