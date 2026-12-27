import { ChangeEvent, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, FileUp, Search } from 'lucide-react';
import { ActiveLyricsOverlay, GraphicLayout, Song } from '../../types/broadcast';
import { generateId, parseTxtSongDocument } from '../../utils/formatters';

interface LyricsDockProps {
  songs: Song[];
  selectedSongId: string;
  activeSlideIndex: number;
  previewSlideIndex: number | null;
  lyricsOverlay: ActiveLyricsOverlay;
  previewLyricsOverlay: ActiveLyricsOverlay;
  onSelectSong: (songId: string) => void;
  onPreviewSlide: (song: Song, slideIndex: number) => void;
  onSendSlide: (song: Song, slideIndex: number) => void;
  onTogglePreview: () => void;
  onToggleVisible: () => void;
  onClearLyrics: () => void;
  onChangeLayout: (layout: GraphicLayout) => void;
  onChangeFontSize: (size: number) => void;
  onOpenManageSongs: () => void;
  onImportSongs?: (songs: Song[]) => void;
}

export function LyricsDock({
  songs,
  selectedSongId,
  activeSlideIndex,
  previewSlideIndex,
  lyricsOverlay,
  previewLyricsOverlay,
  onSelectSong,
  onPreviewSlide,
  onSendSlide,
  onTogglePreview,
  onToggleVisible,
  onClearLyrics,
  onChangeLayout,
  onChangeFontSize,
  onOpenManageSongs,
  onImportSongs,
}: LyricsDockProps) {
  const [query, setQuery] = useState('');
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const txtInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportTxtFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !onImportSongs) return;

    const imported: Song[] = [];
    for (const file of files) {
      try {
        const text = await file.text();
        if (!text.trim()) continue;
        const parsed = parseTxtSongDocument(text, file.name);
        if (parsed.slides.length === 0) continue;
        imported.push({
          id: generateId('song'),
          title: parsed.title,
          author: parsed.author,
          keySignature: parsed.keySignature,
          slides: parsed.slides,
        });
      } catch {}
    }

    if (imported.length > 0) {
      onImportSongs(imported);
      setImportNotice(
        imported.length === 1
          ? `Added "${imported[0].title}" (${imported[0].slides.length} slides)`
          : `Added ${imported.length} songs from .txt`
      );
      window.setTimeout(() => setImportNotice(null), 3500);
    }
  };

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return songs;
    return songs.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.author.toLowerCase().includes(q) ||
        s.slides.some((sl) => sl.lines.toLowerCase().includes(q))
    );
  }, [query, songs]);

  const currentSong = songs.find((s) => s.id === selectedSongId) ?? songs[0];

  const handleStep = (delta: number) => {
    if (!currentSong || currentSong.slides.length === 0) return;
    const baseIdx = lyricsOverlay.visible ? activeSlideIndex : (previewSlideIndex ?? activeSlideIndex);
    const next = Math.max(0, Math.min(currentSong.slides.length - 1, baseIdx + delta));
    if (lyricsOverlay.visible) {
      onSendSlide(currentSong, next);
    } else {
      onPreviewSlide(currentSong, next);
    }
  };

  const liveCandidate = previewLyricsOverlay.visible && previewLyricsOverlay.text.trim()
    ? previewLyricsOverlay
    : lyricsOverlay.text.trim()
    ? lyricsOverlay
    : currentSong?.slides[activeSlideIndex]
    ? {
        visible: false,
        songTitle: currentSong.title,
        section: currentSong.slides[activeSlideIndex].section,
        text: currentSong.slides[activeSlideIndex].lines,
        layout: lyricsOverlay.layout,
        fontSize: lyricsOverlay.fontSize,
      }
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4">
      {/* Left: Song selector + Slide grid */}
      <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-4 min-w-0">
        <div className="flex flex-col gap-2 md:border-r md:border-white/[0.08] md:pr-4">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search songs or lyrics..."
              className="w-full h-8 pl-8 pr-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <div className="flex flex-col gap-1 max-h-[126px] overflow-y-auto studio-scroll pr-1">
            {filteredSongs.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-4 text-center">
                No matching songs.
              </div>
            ) : (
              filteredSongs.map((song) => {
                const selected = song.id === currentSong?.id;
                return (
                  <button
                    key={song.id}
                    type="button"
                    onClick={() => onSelectSong(song.id)}
                    className={`w-full text-left px-2.5 py-2 rounded transition-colors ${
                      selected
                        ? 'bg-blue-500/15 border border-blue-500/40 text-slate-100'
                        : 'hover:bg-white/[0.04] border border-transparent text-slate-300'
                    }`}
                  >
                    <div className="text-[13px] font-medium truncate">
                      {song.title}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {song.author}
                      {song.keySignature ? ` · Key of ${song.keySignature}` : ''}
                      {` · ${song.slides.length} slides`}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={onOpenManageSongs}
              className="text-[11.5px] text-blue-400 hover:text-blue-300 text-left font-medium"
            >
              Manage songs
            </button>
            {onImportSongs && (
              <>
                <input
                  ref={txtInputRef}
                  type="file"
                  accept=".txt,text/plain"
                  multiple
                  onChange={(e) => void handleImportTxtFiles(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => txtInputRef.current?.click()}
                  title="Import song(s) from .txt document (blank lines split verses/slides)"
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-[10.5px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <FileUp className="w-3 h-3 text-blue-400" />
                  <span>Import .txt</span>
                </button>
              </>
            )}
          </div>
          {importNotice && (
            <div className="text-[10.5px] text-emerald-400 truncate">{importNotice}</div>
          )}
        </div>

        {/* Slide buttons grid: single-click = Preview, double-click = On Air */}
        <div className="flex flex-col gap-2.5 min-w-0">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="font-display font-semibold text-slate-100 truncate">
              {currentSong?.title ?? 'Select a song'}
            </span>
            <span className="text-slate-500 shrink-0 hidden sm:inline">
              Click: Preview · Double-click: On Air
            </span>
          </div>

          {currentSong ? (
            <div className="flex items-stretch gap-2 overflow-x-auto studio-scroll pb-1">
              {currentSong.slides.map((slide, idx) => {
                const isOnAir =
                  lyricsOverlay.visible &&
                  lyricsOverlay.songTitle === currentSong.title &&
                  activeSlideIndex === idx;
                const isPvw =
                  previewLyricsOverlay.visible &&
                  previewLyricsOverlay.songTitle === currentSong.title &&
                  previewSlideIndex === idx;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => onPreviewSlide(currentSong, idx)}
                    onDoubleClick={() => onSendSlide(currentSong, idx)}
                    title="Click: Preview · Double-click: On Air"
                    className={`w-[190px] shrink-0 p-2.5 rounded text-left border transition-colors flex flex-col gap-1 ${
                      isOnAir
                        ? 'bg-red-500/15 border-red-500 text-slate-100'
                        : isPvw
                        ? 'bg-emerald-500/15 border-emerald-500 text-slate-100'
                        : 'bg-[#0B0E14] border-white/[0.08] hover:border-blue-500/50 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span
                        className={`font-medium ${
                          isOnAir ? 'text-red-400' : isPvw ? 'text-emerald-400' : 'text-blue-400'
                        }`}
                      >
                        {slide.section}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {isOnAir ? 'AIR' : isPvw ? 'PVW' : `${idx + 1}/${currentSong.slides.length}`}
                      </span>
                    </div>
                    <p className="text-[12px] leading-snug whitespace-pre-line line-clamp-4 text-slate-200">
                      {slide.lines}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="text-[13px] text-slate-500 py-8 text-center">
              No songs in library yet. Add a song from Graphics & Media.
            </div>
          )}
        </div>
      </div>

      {/* Right-hand Live Control column matching Lower Thirds */}
      <div className="flex flex-col gap-2.5 lg:border-l lg:border-white/[0.08] lg:pl-4 h-full">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-slate-200">
            Live Control
          </span>
          <span
            className={`font-mono text-[11px] font-semibold ${
              lyricsOverlay.visible
                ? 'text-red-400'
                : previewLyricsOverlay.visible
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            {lyricsOverlay.visible ? 'ON AIR' : previewLyricsOverlay.visible ? 'PREVIEW' : 'READY'}
          </span>
        </div>

        <div className="rounded bg-[#0B0E14] border border-white/[0.08] p-2 min-h-[54px] flex flex-col justify-center">
          {liveCandidate ? (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                <span className="font-semibold text-blue-400 truncate">
                  {liveCandidate.songTitle || currentSong?.title}
                </span>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                  {liveCandidate.section}
                </span>
              </div>
              <p className="text-[12px] leading-snug text-slate-200 whitespace-pre-line line-clamp-2">
                {liveCandidate.text}
              </p>
            </>
          ) : (
            <p className="text-[12px] text-slate-500 text-center">
              Select a slide to preview or take on air
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5 bg-[#0B0E14] border border-white/[0.08] rounded p-0.5">
          {(['lower-third', 'fullscreen'] as GraphicLayout[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeLayout(mode)}
              className={`h-7 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                lyricsOverlay.layout === mode
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode === 'lower-third' ? 'Lower Third' : 'Full Screen'}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-[11px] text-slate-400 flex-1">
            <span>Size</span>
            <input
              type="range"
              min={70}
              max={130}
              value={lyricsOverlay.fontSize}
              onChange={(e) => onChangeFontSize(Number(e.target.value))}
              className="flex-1 accent-blue-500"
            />
          </label>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              title="Previous slide"
              className="h-7 w-7 rounded bg-[#0B0E14] border border-white/10 text-slate-200 hover:bg-white/[0.08] inline-flex items-center justify-center"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleStep(1)}
              title="Next slide"
              className="h-7 w-7 rounded bg-[#0B0E14] border border-white/10 text-slate-200 hover:bg-white/[0.08] inline-flex items-center justify-center"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClearLyrics}
              disabled={!lyricsOverlay.visible && !previewLyricsOverlay.visible}
              className="h-7 px-2 rounded bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 text-[11px] font-medium text-slate-300 transition-colors"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-auto pt-1">
          <button
            type="button"
            onClick={onTogglePreview}
            disabled={!currentSong && !previewLyricsOverlay.visible}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors disabled:opacity-40 ${
              previewLyricsOverlay.visible
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{previewLyricsOverlay.visible ? 'Hide PVW' : 'Preview'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleVisible}
            disabled={!currentSong && !lyricsOverlay.visible}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors disabled:opacity-40 ${
              lyricsOverlay.visible
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {lyricsOverlay.visible ? (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Off Air</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>On Air</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
