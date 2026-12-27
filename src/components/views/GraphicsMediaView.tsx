import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import { FileUp, Plus, Trash2 } from 'lucide-react';
import {
  LowerThirdPosition,
  LowerThirdPreset,
  LowerThirdStyle,
  Song,
} from '../../types/broadcast';
import { generateId, parseRawLyricsToSlides, parseTxtSongDocument } from '../../utils/formatters';

interface GraphicsMediaViewProps {
  songs: Song[];
  onAddSong: (song: Song) => void;
  onUpdateSong: (song: Song) => void;
  onDeleteSong: (id: string) => void;
  lowerThirdPresets: LowerThirdPreset[];
  onAddLowerThird: (preset: LowerThirdPreset) => void;
  onDeleteLowerThird: (id: string) => void;
  onSendSongToSwitcher: (songId: string) => void;
  backdropOptions: Array<{ label: string; src: string }>;
  activeBackdropSrc: string;
  onSelectBackdrop: (src: string) => void;
  compact?: boolean;
}

export function GraphicsMediaView({
  songs,
  onAddSong,
  onUpdateSong,
  onDeleteSong,
  lowerThirdPresets,
  onAddLowerThird,
  onDeleteLowerThird,
  onSendSongToSwitcher,
  backdropOptions,
  activeBackdropSrc,
  onSelectBackdrop,
  compact = false,
}: GraphicsMediaViewProps) {
  const [section, setSection] = useState<'songs' | 'lower-thirds' | 'backdrops'>('songs');

  // Song form state
  const [editingSongId, setEditingSongId] = useState<string | null>(null);
  const [songTitle, setSongTitle] = useState('');
  const [songAuthor, setSongAuthor] = useState('');
  const [songKey, setSongKey] = useState('G');
  const [rawLyrics, setRawLyrics] = useState('');
  const [txtNotice, setTxtNotice] = useState<string | null>(null);
  const txtFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportTxtFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    let addedCount = 0;
    let lastTitle = '';
    let lastSlides = 0;
    for (const file of files) {
      try {
        const text = await file.text();
        if (!text.trim()) continue;
        const parsed = parseTxtSongDocument(text, file.name);
        if (parsed.slides.length === 0) continue;
        onAddSong({
          id: generateId('song'),
          title: parsed.title,
          author: parsed.author,
          keySignature: parsed.keySignature,
          slides: parsed.slides,
        });
        addedCount += 1;
        lastTitle = parsed.title;
        lastSlides = parsed.slides.length;
      } catch {}
    }

    if (addedCount > 0) {
      setTxtNotice(
        addedCount === 1
          ? `Imported "${lastTitle}" (${lastSlides} slides)`
          : `Imported ${addedCount} songs from .txt`
      );
      window.setTimeout(() => setTxtNotice(null), 4000);
    }
  };

  // Lower third form state
  const [ltName, setLtName] = useState('');
  const [ltTitle, setLtTitle] = useState('');
  const [ltSubtitle, setLtSubtitle] = useState('');
  const [ltStyle, setLtStyle] = useState<LowerThirdStyle>('amber');
  const [ltPosition, setLtPosition] = useState<LowerThirdPosition>('bottom-left');

  const resetSongForm = () => {
    setEditingSongId(null);
    setSongTitle('');
    setSongAuthor('');
    setSongKey('G');
    setRawLyrics('');
  };

  const handleLoadSongForEdit = (song: Song) => {
    setEditingSongId(song.id);
    setSongTitle(song.title);
    setSongAuthor(song.author);
    setSongKey(song.keySignature ?? '');
    setRawLyrics(
      song.slides.map((s) => `${s.section}\n${s.lines}`).join('\n\n')
    );
  };

  const handleSubmitSong = (e: FormEvent) => {
    e.preventDefault();
    if (!songTitle.trim() || !rawLyrics.trim()) return;
    const slides = parseRawLyricsToSlides(rawLyrics, 'slide');
    if (slides.length === 0) return;

    if (editingSongId) {
      onUpdateSong({
        id: editingSongId,
        title: songTitle.trim(),
        author: songAuthor.trim() || 'Unknown',
        keySignature: songKey.trim() || undefined,
        slides,
      });
    } else {
      onAddSong({
        id: generateId('song'),
        title: songTitle.trim(),
        author: songAuthor.trim() || 'Unknown',
        keySignature: songKey.trim() || undefined,
        slides,
      });
    }
    resetSongForm();
  };

  const handleSubmitLowerThird = (e: FormEvent) => {
    e.preventDefault();
    if (!ltTitle.trim()) return;
    onAddLowerThird({
      id: generateId('lt'),
      name: ltName.trim() || ltTitle.trim(),
      title: ltTitle.trim(),
      subtitle: ltSubtitle.trim(),
      style: ltStyle,
      position: ltPosition,
    });
    setLtName('');
    setLtTitle('');
    setLtSubtitle('');
  };

  if (compact) {
    return (
      <div className="space-y-2">
        {/* Single-row horizontal tab switcher */}
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center bg-[#0B0E14] border border-white/[0.08] rounded p-0.5">
            {[
              { id: 'songs', label: `Songs (${songs.length})` },
              { id: 'lower-thirds', label: `Lower Thirds (${lowerThirdPresets.length})` },
              { id: 'backdrops', label: 'Backdrops' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id as 'songs' | 'lower-thirds' | 'backdrops')}
                className={`px-3 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  section === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500 hidden sm:inline truncate">
            {section === 'songs'
              ? 'Manage songs & worship lyrics'
              : section === 'lower-thirds'
              ? 'Create & manage speaker presets'
              : 'Select full-screen worship backdrop'}
          </span>
        </div>

        {section === 'songs' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_440px] gap-3 items-stretch">
            <div className="flex items-stretch gap-2 overflow-x-auto studio-scroll pb-1 min-w-0">
              {songs.length === 0 ? (
                <div className="text-[12px] text-slate-500 flex items-center px-3">
                  No songs yet.
                </div>
              ) : (
                songs.map((song) => (
                  <div
                    key={song.id}
                    className="w-[185px] shrink-0 bg-[#0B0E14] border border-white/[0.08] rounded p-2.5 flex flex-col justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-slate-100 truncate">
                        {song.title}
                      </div>
                      <div className="text-[10.5px] text-slate-400 truncate">
                        {song.author} · {song.keySignature || '—'} · {song.slides.length} sl
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/[0.06] text-[11px]">
                      <button
                        type="button"
                        onClick={() => onSendSongToSwitcher(song.id)}
                        className="text-blue-400 hover:text-blue-300 font-medium"
                      >
                        Live
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadSongForEdit(song)}
                        className="text-slate-300 hover:text-white"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSong(song.id)}
                        title={`Delete ${song.title}`}
                        className="text-slate-500 hover:text-red-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleSubmitSong}
              className="bg-[#0B0E14] border border-white/[0.08] rounded p-2.5 flex flex-col gap-1.5"
            >
              <div className="grid grid-cols-[1fr_1fr_52px] gap-1.5">
                <input
                  type="text"
                  required
                  value={songTitle}
                  onChange={(e) => setSongTitle(e.target.value)}
                  placeholder="Song title"
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 min-w-0"
                />
                <input
                  type="text"
                  value={songAuthor}
                  onChange={(e) => setSongAuthor(e.target.value)}
                  placeholder="Author"
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 min-w-0"
                />
                <input
                  type="text"
                  value={songKey}
                  onChange={(e) => setSongKey(e.target.value)}
                  placeholder="Key"
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 text-center"
                />
              </div>
              <div className="flex items-stretch gap-1.5">
                <textarea
                  required
                  rows={2}
                  value={rawLyrics}
                  onChange={(e) => setRawLyrics(e.target.value)}
                  placeholder="Lyrics (blank lines split slides)..."
                  className="flex-1 p-1.5 rounded bg-[#131720] border border-white/10 text-[11px] leading-snug text-slate-100 resize-none"
                />
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    type="submit"
                    className="flex-1 px-3 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{editingSongId ? 'Save' : 'Add'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => txtFileInputRef.current?.click()}
                    title="Import .txt song file (blank lines split verses)"
                    className="h-6 px-2 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[10px] text-slate-200 inline-flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    <FileUp className="w-2.5 h-2.5 text-blue-400" />
                    <span>.txt</span>
                  </button>
                  {editingSongId && (
                    <button
                      type="button"
                      onClick={resetSongForm}
                      className="h-6 px-2 rounded bg-white/[0.06] text-[10px] text-slate-300"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
              <input
                ref={txtFileInputRef}
                type="file"
                accept=".txt,text/plain"
                multiple
                onChange={(e) => void handleImportTxtFiles(e)}
                className="hidden"
              />
              {txtNotice && (
                <div className="text-[10.5px] text-emerald-400 truncate">{txtNotice}</div>
              )}
            </form>
          </div>
        )}

        {section === 'lower-thirds' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-3 items-stretch">
            <div className="flex items-stretch gap-2 overflow-x-auto studio-scroll pb-1 min-w-0">
              {lowerThirdPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="w-[185px] shrink-0 bg-[#0B0E14] border border-white/[0.08] rounded p-2.5 flex flex-col justify-between gap-1.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span className="truncate">{preset.name}</span>
                      <span className="capitalize shrink-0">{preset.style === 'amber' ? 'blue' : preset.style}</span>
                    </div>
                    <div className="text-[12px] font-semibold text-slate-100 truncate mt-0.5">
                      {preset.title}
                    </div>
                    <div className="text-[10.5px] text-slate-400 truncate">
                      {preset.subtitle || 'No subtitle'}
                    </div>
                  </div>
                  <div className="flex justify-end border-t border-white/[0.06] pt-1">
                    <button
                      type="button"
                      onClick={() => onDeleteLowerThird(preset.id)}
                      className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleSubmitLowerThird}
              className="bg-[#0B0E14] border border-white/[0.08] rounded p-2.5 flex flex-col gap-1.5"
            >
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="text"
                  value={ltName}
                  onChange={(e) => setLtName(e.target.value)}
                  placeholder="Label"
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 min-w-0"
                />
                <input
                  type="text"
                  required
                  value={ltTitle}
                  onChange={(e) => setLtTitle(e.target.value)}
                  placeholder="Primary line"
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 min-w-0"
                />
                <input
                  type="text"
                  value={ltSubtitle}
                  onChange={(e) => setLtSubtitle(e.target.value)}
                  placeholder="Subtitle"
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11.5px] text-slate-100 min-w-0"
                />
              </div>
              <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                <select
                  value={ltStyle}
                  onChange={(e) => setLtStyle(e.target.value as LowerThirdStyle)}
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11px] text-slate-200"
                >
                  <option value="amber">Studio Blue</option>
                  <option value="slate">Slate</option>
                  <option value="minimal">Minimal</option>
                </select>
                <select
                  value={ltPosition}
                  onChange={(e) => setLtPosition(e.target.value as LowerThirdPosition)}
                  className="h-7 px-2 rounded bg-[#131720] border border-white/10 text-[11px] text-slate-200"
                >
                  <option value="bottom-left">Bottom Left</option>
                  <option value="bottom-center">Center</option>
                </select>
                <button
                  type="submit"
                  className="h-7 px-3 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold whitespace-nowrap"
                >
                  Save Preset
                </button>
              </div>
            </form>
          </div>
        )}

        {section === 'backdrops' && (
          <div className="flex items-stretch gap-2.5 overflow-x-auto studio-scroll pb-1">
            {backdropOptions.map((opt) => {
              const selected = activeBackdropSrc === opt.src;
              return (
                <button
                  key={opt.src}
                  type="button"
                  onClick={() => onSelectBackdrop(opt.src)}
                  className={`w-[210px] shrink-0 rounded overflow-hidden border text-left transition-colors ${
                    selected
                      ? 'border-blue-500'
                      : 'border-white/[0.08] hover:border-white/25'
                  }`}
                >
                  <div className="h-[88px] bg-[#090B0F] overflow-hidden">
                    <img
                      src={opt.src}
                      alt={opt.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="px-2.5 py-1.5 bg-[#0B0E14] flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-100 truncate">{opt.label}</span>
                    {selected && (
                      <span className="text-blue-400 font-medium shrink-0 ml-2">Active</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto w-full p-4 lg:p-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <h1 className="font-display text-[22px] font-semibold tracking-tight text-slate-100">
            Graphics & Media Library
          </h1>
          <p className="text-[13px] text-slate-400 mt-0.5">
            Organize worship lyrics, speaker lower thirds, and full-screen backgrounds
          </p>
        </div>

        <div className="inline-flex items-center bg-[#131720] border border-white/[0.08] rounded-md p-1">
          {[
            { id: 'songs', label: `Songs (${songs.length})` },
            { id: 'lower-thirds', label: `Lower Thirds (${lowerThirdPresets.length})` },
            { id: 'backdrops', label: 'Backdrops' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id as 'songs' | 'lower-thirds' | 'backdrops')}
              className={`px-3.5 py-1.5 rounded text-[12px] font-medium transition-colors whitespace-nowrap ${
                section === tab.id
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {section === 'songs' && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_440px] gap-6 items-start">
          {/* Song table */}
          <div className="bg-[#131720] border border-white/[0.08] rounded-md overflow-hidden">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#0F131A] text-slate-400 text-[11px] border-b border-white/[0.08]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Title</th>
                  <th className="py-2.5 px-3 font-medium">Author</th>
                  <th className="py-2.5 px-3 font-medium text-right">Key</th>
                  <th className="py-2.5 px-3 font-medium text-right">Slides</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {songs.map((song) => (
                  <tr key={song.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-100">
                      {song.title}
                    </td>
                    <td className="py-3 px-3 text-slate-400">{song.author}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-300">
                      {song.keySignature || '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-300">
                      {song.slides.length}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSendSongToSwitcher(song.id)}
                          className="text-[12px] text-blue-400 hover:text-blue-300 font-medium"
                        >
                          Open Live
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLoadSongForEdit(song)}
                          className="text-[12px] text-slate-300 hover:text-white"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSong(song.id)}
                          title={`Delete ${song.title}`}
                          className="text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Song editor */}
          <form
            onSubmit={handleSubmitSong}
            className="bg-[#131720] border border-white/[0.08] rounded-md p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[15px] font-semibold text-slate-100">
                {editingSongId ? 'Edit Song' : 'Add New Song'}
              </h2>
              <div className="flex items-center gap-2">
                <input
                  ref={txtFileInputRef}
                  type="file"
                  accept=".txt,text/plain"
                  multiple
                  onChange={(e) => void handleImportTxtFiles(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => txtFileInputRef.current?.click()}
                  className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-[11.5px] font-medium inline-flex items-center gap-1.5"
                >
                  <FileUp className="w-3.5 h-3.5 text-blue-400" />
                  <span>Import .txt</span>
                </button>
                {editingSongId && (
                  <button
                    type="button"
                    onClick={resetSongForm}
                    className="text-[12px] text-slate-400 hover:text-slate-200"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
            {txtNotice && (
              <div className="text-[11.5px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded px-2.5 py-1.5">
                {txtNotice}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] text-slate-400">Song Title</label>
              <input
                type="text"
                required
                value={songTitle}
                onChange={(e) => setSongTitle(e.target.value)}
                placeholder="Holy, Holy, Holy"
                className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
              />
            </div>

            <div className="grid grid-cols-[1fr_80px] gap-2.5">
              <div className="space-y-1.5">
                <label className="text-[11px] text-slate-400">Author / Writer</label>
                <input
                  type="text"
                  value={songAuthor}
                  onChange={(e) => setSongAuthor(e.target.value)}
                  placeholder="Reginald Heber"
                  className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] text-slate-400">Key</label>
                <input
                  type="text"
                  value={songKey}
                  onChange={(e) => setSongKey(e.target.value)}
                  placeholder="D"
                  className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-slate-400">
                Lyrics (blank lines split into slides; optional Verse 1 / Chorus headers)
              </label>
              <textarea
                required
                rows={9}
                value={rawLyrics}
                onChange={(e) => setRawLyrics(e.target.value)}
                placeholder={`Verse 1\nHoly, holy, holy! Lord God Almighty!\nEarly in the morning our song shall rise to Thee\n\nChorus\nHoly, holy, holy, merciful and mighty!`}
                className="w-full p-3 rounded bg-[#0B0E14] border border-white/10 text-[12px] leading-relaxed text-slate-100 font-sans resize-y"
              />
            </div>

            <button
              type="submit"
              className="w-full h-9 rounded bg-blue-600 hover:bg-blue-500 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>{editingSongId ? 'Save Changes' : 'Add Song to Library'}</span>
            </button>
          </form>
        </div>
      )}

      {section === 'lower-thirds' && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {lowerThirdPresets.map((preset) => (
              <div
                key={preset.id}
                className="bg-[#131720] border border-white/[0.08] rounded-md p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{preset.name}</span>
                    <span className="capitalize">
                      {preset.style} · {preset.position === 'bottom-center' ? 'Center' : 'Left'}
                    </span>
                  </div>
                  <div className="text-[15px] font-semibold text-slate-100 mt-1.5">
                    {preset.title}
                  </div>
                  <div className="text-[12px] text-slate-400 mt-0.5">
                    {preset.subtitle || 'No subtitle'}
                  </div>
                </div>
                <div className="flex justify-end border-t border-white/[0.06] pt-2.5">
                  <button
                    type="button"
                    onClick={() => onDeleteLowerThird(preset.id)}
                    className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleSubmitLowerThird}
            className="bg-[#131720] border border-white/[0.08] rounded-md p-4 space-y-3"
          >
            <h2 className="font-display text-[15px] font-semibold text-slate-100">
              Create Lower Third Preset
            </h2>
            <input
              type="text"
              value={ltName}
              onChange={(e) => setLtName(e.target.value)}
              placeholder="Preset label (e.g. Youth Pastor)"
              className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
            />
            <input
              type="text"
              required
              value={ltTitle}
              onChange={(e) => setLtTitle(e.target.value)}
              placeholder="Primary line (Name or headline)"
              className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
            />
            <input
              type="text"
              value={ltSubtitle}
              onChange={(e) => setLtSubtitle(e.target.value)}
              placeholder="Subtitle (Role or announcement)"
              className="w-full h-9 px-3 rounded bg-[#0B0E14] border border-white/10 text-[13px] text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={ltStyle}
                onChange={(e) => setLtStyle(e.target.value as LowerThirdStyle)}
                className="h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-200"
              >
                <option value="amber">Studio Blue</option>
                <option value="slate">Sanctuary Slate</option>
                <option value="minimal">Minimal</option>
              </select>
              <select
                value={ltPosition}
                onChange={(e) => setLtPosition(e.target.value as LowerThirdPosition)}
                className="h-9 px-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-200"
              >
                <option value="bottom-left">Bottom Left</option>
                <option value="bottom-center">Bottom Center</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full h-9 rounded bg-blue-600 hover:bg-blue-500 text-white text-[13px] font-semibold"
            >
              Save Lower Third
            </button>
          </form>
        </div>
      )}

      {section === 'backdrops' && (
        <div className="space-y-3">
          <p className="text-[13px] text-slate-400">
            Select the default backdrop used behind full-screen lyrics, Bible verses, and countdown timers.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {backdropOptions.map((opt) => {
              const selected = activeBackdropSrc === opt.src;
              return (
                <button
                  key={opt.src}
                  type="button"
                  onClick={() => onSelectBackdrop(opt.src)}
                  className={`rounded-md overflow-hidden border text-left transition-colors ${
                    selected
                      ? 'border-blue-500'
                      : 'border-white/[0.08] hover:border-white/25'
                  }`}
                >
                  <div className="aspect-video bg-[#090B0F] overflow-hidden">
                    <img
                      src={opt.src}
                      alt={opt.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="px-3 py-2 bg-[#131720] flex items-center justify-between text-[12px]">
                    <span className="font-medium text-slate-100">{opt.label}</span>
                    {selected && (
                      <span className="text-blue-400 font-medium">Selected</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
