import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Bookmark, BookOpen, Eye, EyeOff, Loader2, Search, Trash2 } from 'lucide-react';
import {
  ActiveBibleOverlay,
  BibleBookmark,
  BibleTranslation,
  BibleVerse,
  GraphicLayout,
} from '../../types/broadcast';
import {
  BIBLE_BOOKS,
  BIBLE_VERSIONS,
  getBibleBookById,
  parseScriptureReference,
} from '../../data/bibleBooks';

interface ChapterVerse {
  verse: number;
  text: string;
}

interface SearchHit {
  book: number;
  chapter: number;
  verse: number;
  text: string;
  translation: string;
}

interface BibleDockProps {
  verses: BibleVerse[];
  bookmarks: BibleBookmark[];
  bibleOverlay: ActiveBibleOverlay;
  previewBibleOverlay: ActiveBibleOverlay;
  onPreviewVerse: (verse: { reference: string; text: string; translation: string }) => void;
  onSendVerse: (verse: { reference: string; text: string; translation: string }) => void;
  onClearBible: () => void;
  onClearPreviewBible: () => void;
  onToggleBookmark: (bookmark: Omit<BibleBookmark, 'id' | 'savedAt'>) => void;
  onRemoveBookmark: (id: string) => void;
  onTogglePreview: () => void;
  onToggleVisible: () => void;
  onChangeLayout: (layout: GraphicLayout) => void;
  onAddRecentVerse: (verse: BibleVerse) => void;
}

export function BibleDock({
  verses,
  bookmarks,
  bibleOverlay,
  previewBibleOverlay,
  onPreviewVerse,
  onSendVerse,
  onClearBible,
  onClearPreviewBible,
  onToggleBookmark,
  onRemoveBookmark,
  onTogglePreview,
  onToggleVisible,
  onChangeLayout,
  onAddRecentVerse,
}: BibleDockProps) {
  const [translation, setTranslation] = useState<BibleTranslation>('KJV');
  const [bookId, setBookId] = useState<number>(43); // John
  const [chapter, setChapter] = useState<number>(3);
  const [chapterVerses, setChapterVerses] = useState<ChapterVerse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [customRef, setCustomRef] = useState('');
  const [customText, setCustomText] = useState('');
  const [showCustom, setShowCustom] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);

  const currentBook = getBibleBookById(bookId) ?? BIBLE_BOOKS[42];
  const isLuganda = translation === 'LUG';
  const displayBookName = (b = currentBook) => (isLuganda ? b.lgName : b.name);

  const isBookmarked = useCallback(
    (reference: string, tr: string) => {
      const rKey = reference.trim().toLowerCase();
      const tKey = tr.trim().toLowerCase();
      return bookmarks.some(
        (b) =>
          b.reference.trim().toLowerCase() === rKey &&
          b.translation.trim().toLowerCase() === tKey
      );
    },
    [bookmarks]
  );

  const loadChapter = useCallback(
    async (ver: BibleTranslation, bId: number, chNum: number) => {
      setError(null);
      setLoading(true);
      try {
        const resp = await fetch(
          `/api/bible/chapter?version=${encodeURIComponent(ver)}&book=${bId}&chapter=${chNum}`
        );
        if (!resp.ok) {
          const data = await resp.json().catch(() => ({}));
          throw new Error(data.error || `Could not load chapter (${resp.status}).`);
        }
        const data = (await resp.json()) as { verses?: ChapterVerse[] };
        setChapterVerses(Array.isArray(data.verses) ? data.verses : []);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load chapter. Check connection or try another version.'
        );
        setChapterVerses([]);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Auto-load chapter whenever version, book, or chapter changes
  useEffect(() => {
    loadChapter(translation, bookId, chapter);
  }, [bookId, chapter, loadChapter, translation]);

  const handleBookChange = (nextBookId: number) => {
    setBookId(nextBookId);
    setChapter(1);
    setSearchResults(null);
    setShowBookmarks(false);
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }

    // 1. Try direct reference lookup (e.g., "John 3:16", "Yokaana 3:16", "Psalm 23")
    const parsed = parseScriptureReference(q);
    if (parsed) {
      setSearchResults(null);
      setShowBookmarks(false);
      setBookId(parsed.book.id);
      setChapter(parsed.chapter);
      if (parsed.verseStart) {
        // Fetch chapter and preview exact verse/range
        try {
          const resp = await fetch(
            `/api/bible/chapter?version=${encodeURIComponent(translation)}&book=${parsed.book.id}&chapter=${parsed.chapter}`
          );
          if (resp.ok) {
            const data = (await resp.json()) as { verses?: ChapterVerse[] };
            const list = data.verses ?? [];
            const start = parsed.verseStart;
            const end = parsed.verseEnd ?? start;
            const picked = list.filter((v) => v.verse >= start && v.verse <= end);
            if (picked.length > 0) {
              const refLabel = `${isLuganda ? parsed.book.lgName : parsed.book.name} ${parsed.chapter}:${
                end > start ? `${start}-${end}` : start
              }`;
              const text = picked.map((v) => v.text).join(' ');
              const payload = { reference: refLabel, text, translation };
              onPreviewVerse(payload);
              onAddRecentVerse({
                id: `live-${Date.now()}`,
                reference: refLabel,
                book: isLuganda ? parsed.book.lgName : parsed.book.name,
                chapter: parsed.chapter,
                verse: end > start ? `${start}-${end}` : String(start),
                text,
                translation,
                category: 'Lookup',
              });
            }
          }
        } catch {
          // Chapter load error handled by effect
        }
      }
      return;
    }

    // 2. Otherwise perform full-Bible keyword search
    if (q.length < 2) return;
    setError(null);
    setShowBookmarks(false);
    setSearching(true);
    try {
      const resp = await fetch(
        `/api/bible/search?version=${encodeURIComponent(translation)}&q=${encodeURIComponent(q)}`
      );
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || 'Search failed.');
      }
      const data = (await resp.json()) as { results?: SearchHit[] };
      setSearchResults(data.results ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bible search unavailable.');
    } finally {
      setSearching(false);
    }
  };

  const chapterCount = currentBook.chapters;
  const liveCandidate = previewBibleOverlay.visible && previewBibleOverlay.text.trim()
    ? previewBibleOverlay
    : bibleOverlay.text.trim()
    ? bibleOverlay
    : previewBibleOverlay.text.trim()
    ? previewBibleOverlay
    : null;
  const canToggle = Boolean(liveCandidate || bibleOverlay.visible || previewBibleOverlay.visible);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4">
      <div className="flex flex-col gap-2 min-w-0">
      {/* Top Toolbar: Version selector, Book, Chapter, Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[260px]">
          <select
            aria-label="Bible version"
            value={translation}
            onChange={(e) => {
              setTranslation(e.target.value as BibleTranslation);
              setSearchResults(null);
            }}
            className="h-8 px-2 rounded bg-[#0B0E14] border border-blue-500/40 text-[12px] font-semibold text-blue-300"
          >
            {BIBLE_VERSIONS.map((v) => (
              <option key={v.code} value={v.code}>
                {v.label} — {v.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Bible book"
            value={bookId}
            onChange={(e) => handleBookChange(Number(e.target.value))}
            className="h-8 px-2 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 max-w-[165px]"
          >
            <optgroup label="Old Testament">
              {BIBLE_BOOKS.filter((b) => b.testament === 'OT').map((b) => (
                <option key={b.id} value={b.id}>
                  {displayBookName(b)}
                </option>
              ))}
            </optgroup>
            <optgroup label="New Testament">
              {BIBLE_BOOKS.filter((b) => b.testament === 'NT').map((b) => (
                <option key={b.id} value={b.id}>
                  {displayBookName(b)}
                </option>
              ))}
            </optgroup>
          </select>

          <select
            aria-label="Bible chapter"
            value={chapter}
            onChange={(e) => {
              setChapter(Number(e.target.value));
              setSearchResults(null);
            }}
            className="h-8 px-2 rounded bg-[#0B0E14] border border-white/10 text-[12px] font-mono tabular-nums text-slate-100 w-[72px]"
          >
            {Array.from({ length: chapterCount }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Ch {n}
              </option>
            ))}
          </select>

          <form onSubmit={handleSearch} className="flex items-center gap-1.5 flex-1 min-w-[180px]">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (!e.target.value.trim()) setSearchResults(null);
                }}
                placeholder="Reference (John 3:16) or keyword..."
                className="w-full h-8 pl-8 pr-2.5 rounded bg-[#0B0E14] border border-white/10 text-[12px] text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="h-8 px-2.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[12px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookOpen className="w-3.5 h-3.5" />}
              <span>Find</span>
            </button>
          </form>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowBookmarks((p) => !p)}
            className={`h-8 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              showBookmarks
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
            }`}
          >
            <Bookmark
              className="w-3.5 h-3.5"
              fill={showBookmarks || bookmarks.length > 0 ? 'currentColor' : 'none'}
            />
            <span>Bookmarks{bookmarks.length > 0 ? ` (${bookmarks.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCustom((p) => !p)}
            className={`h-8 px-2.5 rounded text-[11px] font-medium whitespace-nowrap ${
              showCustom
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
            }`}
          >
            Custom
          </button>
        </div>
      </div>

      {/* Quick version strip */}
      <div className="flex items-center gap-1 overflow-x-auto studio-scroll pb-0.5">
        {BIBLE_VERSIONS.map((v) => {
          const active = translation === v.code;
          return (
            <button
              key={v.code}
              type="button"
              title={v.name}
              onClick={() => {
                setTranslation(v.code);
                setSearchResults(null);
              }}
              className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#0B0E14] text-slate-400 hover:text-slate-100 border border-white/[0.07]'
              }`}
            >
              {v.label}
            </button>
          );
        })}
        <span className="ml-auto hidden xl:inline text-[11px] text-slate-500 whitespace-nowrap pl-2">
          Click: Preview · Double-click: On Air
        </span>
      </div>

      {error && <p className="text-[12px] text-blue-300">{error}</p>}

      {/* Custom scripture slide drawer */}
      {showCustom && (
        <div className="bg-[#0B0E14] border border-white/[0.08] rounded-md p-2.5 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={customRef}
            onChange={(e) => setCustomRef(e.target.value)}
            placeholder="Reference (e.g. Micah 6:8)"
            className="h-8 px-2.5 rounded bg-[#131720] border border-white/10 text-[12px] text-slate-100 w-44"
          />
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Paste custom scripture text..."
            className="h-8 px-2.5 rounded bg-[#131720] border border-white/10 text-[12px] text-slate-100 flex-1 min-w-[200px]"
          />
          <button
            type="button"
            disabled={!customRef.trim() || !customText.trim()}
            onClick={() =>
              onPreviewVerse({
                reference: customRef.trim(),
                text: customText.trim(),
                translation,
              })
            }
            className="h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[12px] font-semibold"
          >
            Preview
          </button>
          <button
            type="button"
            disabled={!customRef.trim() || !customText.trim()}
            onClick={() =>
              onSendVerse({
                reference: customRef.trim(),
                text: customText.trim(),
                translation,
              })
            }
            className="h-8 px-3 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[12px] font-semibold"
          >
            Send On Air
          </button>
        </div>
      )}

      {/* Main Verse Strip (Bookmarks, Chapter, Search Results, or Fallback) */}
      <div className="overflow-x-auto studio-scroll pb-1">
        {showBookmarks ? (
          bookmarks.length === 0 ? (
            <div className="text-[12px] text-slate-400 py-6 text-center">
              No bookmarked verses yet. Click the bookmark icon on any verse to save it.
            </div>
          ) : (
            <div className="flex items-stretch gap-2">
              {bookmarks.map((bm) => {
                const isAir = bibleOverlay.visible && bibleOverlay.reference === bm.reference;
                const isPvw = previewBibleOverlay.visible && previewBibleOverlay.reference === bm.reference;
                const payload = { reference: bm.reference, text: bm.text, translation: bm.translation };
                return (
                  <div
                    key={bm.id}
                    className={`w-[210px] shrink-0 relative rounded border transition-colors ${
                      isAir
                        ? 'bg-red-500/15 border-red-500'
                        : isPvw
                        ? 'bg-emerald-500/15 border-emerald-500'
                        : 'bg-[#0B0E14] border-white/[0.08] hover:border-amber-500/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPreviewVerse(payload)}
                      onDoubleClick={() => onSendVerse(payload)}
                      title="Click: Preview · Double-click: On Air"
                      className="w-full p-2.5 pr-8 text-left"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={`font-semibold truncate ${isAir ? 'text-red-400' : isPvw ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {bm.reference}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {isAir ? 'AIR' : isPvw ? 'PVW' : bm.translation}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-300 line-clamp-3">
                        {bm.text}
                      </p>
                    </button>
                    <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => onRemoveBookmark(bm.id)}
                        title="Remove bookmark"
                        aria-label={`Remove bookmark for ${bm.reference}`}
                        className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-white/[0.08] transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    {bm.bookId && bm.chapter && (
                      <div className="px-2.5 pb-2 pt-0 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            const matchedVer = BIBLE_VERSIONS.find((v) => v.code === bm.translation);
                            if (matchedVer) setTranslation(matchedVer.code);
                            setBookId(bm.bookId as number);
                            setChapter(bm.chapter as number);
                            setSearchResults(null);
                            setShowBookmarks(false);
                          }}
                          className="text-[10px] font-medium text-blue-400 hover:text-blue-300"
                        >
                          Open chapter
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : loading || searching ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
            <span>
              {isLuganda
                ? 'Loading Luganda Bible (Bayibuli Entukuvu)...'
                : `Loading ${displayBookName()} ${chapter} (${translation})...`}
            </span>
          </div>
        ) : searchResults !== null ? (
          searchResults.length === 0 ? (
            <div className="text-[12px] text-slate-400 py-8 text-center">
              No verses matched “{query}” in {translation}.
            </div>
          ) : (
            <div className="flex items-stretch gap-2">
              {searchResults.map((hit, idx) => {
                const bMeta = getBibleBookById(hit.book);
                const refLabel = `${bMeta ? displayBookName(bMeta) : `Book ${hit.book}`} ${hit.chapter}:${hit.verse}`;
                const isAir = bibleOverlay.visible && bibleOverlay.reference === refLabel;
                const isPvw = previewBibleOverlay.visible && previewBibleOverlay.reference === refLabel;
                const saved = isBookmarked(refLabel, hit.translation);
                const payload = { reference: refLabel, text: hit.text, translation: hit.translation };
                return (
                  <div
                    key={`${hit.book}-${hit.chapter}-${hit.verse}-${idx}`}
                    className={`w-[210px] shrink-0 relative rounded border transition-colors ${
                      isAir
                        ? 'bg-red-500/15 border-red-500'
                        : isPvw
                        ? 'bg-emerald-500/15 border-emerald-500'
                        : 'bg-[#0B0E14] border-white/[0.08] hover:border-blue-500/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPreviewVerse(payload)}
                      onDoubleClick={() => onSendVerse(payload)}
                      title="Click: Preview · Double-click: On Air"
                      className="w-full p-2.5 pr-8 text-left"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={`font-semibold truncate ${isAir ? 'text-red-400' : isPvw ? 'text-emerald-400' : 'text-blue-400'}`}>
                          {refLabel}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {isAir ? 'AIR' : isPvw ? 'PVW' : hit.translation}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-300 line-clamp-3">
                        {hit.text}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleBookmark({
                          reference: refLabel,
                          text: hit.text,
                          translation: hit.translation,
                          bookId: hit.book,
                          chapter: hit.chapter,
                        })
                      }
                      title={saved ? 'Remove bookmark' : 'Bookmark verse'}
                      aria-label={saved ? `Remove bookmark for ${refLabel}` : `Bookmark ${refLabel}`}
                      className={`absolute top-1.5 right-1.5 p-1 rounded transition-colors hover:bg-white/[0.08] ${
                        saved ? 'text-amber-400' : 'text-slate-500 hover:text-amber-300'
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5" fill={saved ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          )
        ) : chapterVerses.length > 0 ? (
          <div className="flex items-stretch gap-2">
            {chapterVerses.map((v) => {
              const refLabel = `${displayBookName()} ${chapter}:${v.verse}`;
              const isAir = bibleOverlay.visible && bibleOverlay.reference === refLabel;
              const isPvw = previewBibleOverlay.visible && previewBibleOverlay.reference === refLabel;
              const saved = isBookmarked(refLabel, translation);
              const payload = { reference: refLabel, text: v.text, translation };
              return (
                <div
                  key={v.verse}
                  className={`w-[210px] shrink-0 relative rounded border transition-colors ${
                    isAir
                      ? 'bg-red-500/15 border-red-500'
                      : isPvw
                      ? 'bg-emerald-500/15 border-emerald-500'
                      : 'bg-[#0B0E14] border-white/[0.08] hover:border-blue-500/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPreviewVerse(payload)}
                    onDoubleClick={() => onSendVerse(payload)}
                    title="Click: Preview · Double-click: On Air"
                    className="w-full p-2.5 pr-8 text-left"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-semibold truncate ${isAir ? 'text-red-400' : isPvw ? 'text-emerald-400' : 'text-blue-400'}`}>
                        {refLabel}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {isAir ? 'AIR' : isPvw ? 'PVW' : translation}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-slate-300 line-clamp-3">
                      {v.text}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onToggleBookmark({
                        reference: refLabel,
                        text: v.text,
                        translation,
                        bookId,
                        chapter,
                      })
                    }
                    title={saved ? 'Remove bookmark' : 'Bookmark verse'}
                    aria-label={saved ? `Remove bookmark for ${refLabel}` : `Bookmark ${refLabel}`}
                    className={`absolute top-1.5 right-1.5 p-1 rounded transition-colors hover:bg-white/[0.08] ${
                      saved ? 'text-amber-400' : 'text-slate-500 hover:text-amber-300'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" fill={saved ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          /* Quick offline fallback verses */
          <div className="flex items-stretch gap-2">
            {verses.map((v) => {
              const isAir = bibleOverlay.visible && bibleOverlay.reference === v.reference;
              const isPvw = previewBibleOverlay.visible && previewBibleOverlay.reference === v.reference;
              const saved = isBookmarked(v.reference, v.translation);
              const payload = { reference: v.reference, text: v.text, translation: v.translation };
              return (
                <div
                  key={v.id}
                  className={`w-[210px] shrink-0 relative rounded border transition-colors ${
                    isAir
                      ? 'bg-red-500/15 border-red-500'
                      : isPvw
                      ? 'bg-emerald-500/15 border-emerald-500'
                      : 'bg-[#0B0E14] border-white/[0.08] hover:border-blue-500/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPreviewVerse(payload)}
                    onDoubleClick={() => onSendVerse(payload)}
                    className="w-full p-2.5 pr-8 text-left"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-blue-400 truncate">{v.reference}</span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">{v.translation}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-slate-300 line-clamp-3">{v.text}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onToggleBookmark({
                        reference: v.reference,
                        text: v.text,
                        translation: v.translation,
                      })
                    }
                    title={saved ? 'Remove bookmark' : 'Bookmark verse'}
                    aria-label={saved ? `Remove bookmark for ${v.reference}` : `Bookmark ${v.reference}`}
                    className={`absolute top-1.5 right-1.5 p-1 rounded transition-colors hover:bg-white/[0.08] ${
                      saved ? 'text-amber-400' : 'text-slate-500 hover:text-amber-300'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" fill={saved ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })}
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
              bibleOverlay.visible
                ? 'text-red-400'
                : previewBibleOverlay.visible
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            {bibleOverlay.visible ? 'ON AIR' : previewBibleOverlay.visible ? 'PREVIEW' : 'READY'}
          </span>
        </div>

        <div className="rounded bg-[#0B0E14] border border-white/[0.08] p-2 min-h-[58px] flex flex-col justify-center">
          {liveCandidate ? (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                <span className="font-semibold text-blue-400 truncate">
                  {liveCandidate.reference}
                </span>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                  {liveCandidate.translation}
                </span>
              </div>
              <p className="text-[12px] leading-snug text-slate-200 line-clamp-3">
                {liveCandidate.text}
              </p>
            </>
          ) : (
            <p className="text-[12px] text-slate-500 text-center">
              Select a verse to preview or take on air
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
                bibleOverlay.layout === mode
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode === 'lower-third' ? 'Lower Third' : 'Full Screen'}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!liveCandidate}
            onClick={() => {
              if (!liveCandidate) return;
              onToggleBookmark({
                reference: liveCandidate.reference,
                text: liveCandidate.text,
                translation: liveCandidate.translation,
              });
            }}
            className={`h-8 rounded inline-flex items-center justify-center gap-1.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
              liveCandidate && isBookmarked(liveCandidate.reference, liveCandidate.translation)
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-300'
            }`}
          >
            <Bookmark
              className="w-3.5 h-3.5"
              fill={
                liveCandidate && isBookmarked(liveCandidate.reference, liveCandidate.translation)
                  ? 'currentColor'
                  : 'none'
              }
            />
            <span>
              {liveCandidate && isBookmarked(liveCandidate.reference, liveCandidate.translation)
                ? 'Bookmarked'
                : 'Bookmark'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClearBible();
              onClearPreviewBible();
            }}
            disabled={!bibleOverlay.visible && !previewBibleOverlay.visible}
            className="h-8 rounded bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 text-[11px] font-medium text-slate-300 transition-colors"
          >
            Clear Overlay
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-auto pt-1">
          <button
            type="button"
            onClick={onTogglePreview}
            disabled={!canToggle}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors disabled:opacity-40 ${
              previewBibleOverlay.visible
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-white/[0.08] hover:bg-white/[0.15] text-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{previewBibleOverlay.visible ? 'Hide PVW' : 'Preview'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleVisible}
            disabled={!canToggle}
            className={`h-9 rounded inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors disabled:opacity-40 ${
              bibleOverlay.visible
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {bibleOverlay.visible ? (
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
