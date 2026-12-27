import express from 'express';

export interface BibleVersionMeta {
  code: string;
  apiCode: string;
  name: string;
  shortDesc: string;
  language: 'en' | 'lg';
}

export const SUPPORTED_BIBLE_VERSIONS: BibleVersionMeta[] = [
  { code: 'KJV', apiCode: 'KJV', name: 'King James Version', shortDesc: 'Classic 1611 English', language: 'en' },
  { code: 'NKJV', apiCode: 'NKJV', name: 'New King James Version', shortDesc: 'Modern classic accuracy', language: 'en' },
  { code: 'MSG', apiCode: 'MSG', name: 'The Message', shortDesc: 'Contemporary paraphrase', language: 'en' },
  { code: 'LUG', apiCode: 'LUG', name: 'Luganda (Bayibuli Entukuvu)', shortDesc: 'Complete 66-book Luganda', language: 'lg' },
  { code: 'ASV', apiCode: 'ASV', name: 'American Standard Version', shortDesc: 'Literal scholarly translation', language: 'en' },
  { code: 'AMP', apiCode: 'AMP', name: 'Amplified Bible', shortDesc: 'Expanded nuance & clarity', language: 'en' },
  { code: 'ESV', apiCode: 'ESV', name: 'English Standard Version', shortDesc: 'Essentially literal modern', language: 'en' },
  { code: 'NLT', apiCode: 'NLT', name: 'New Living Translation', shortDesc: 'Warm thought-for-thought', language: 'en' },
  { code: 'CSB', apiCode: 'CSB17', name: 'Christian Standard Bible', shortDesc: 'Readable & faithful', language: 'en' },
  { code: 'NASB', apiCode: 'NASB', name: 'New American Standard Bible', shortDesc: 'Word-for-word precision', language: 'en' },
  { code: 'WEB', apiCode: 'WEB', name: 'World English Bible', shortDesc: 'Public domain modern', language: 'en' },
  { code: 'GNT', apiCode: 'GNT', name: 'Good News Translation', shortDesc: 'Clear everyday English', language: 'en' },
  { code: 'BSB', apiCode: 'BSB', name: 'Berean Standard Bible', shortDesc: 'Modern church classic', language: 'en' },
];

const VERSION_MAP = new Map<string, BibleVersionMeta>(
  SUPPORTED_BIBLE_VERSIONS.map((v) => [v.code.toUpperCase(), v])
);

const LUGANDA_JSON_URL =
  'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/lg_olcb.json';

interface LugandaBook {
  abbrev: string;
  name: string;
  chapters: string[][];
}

interface CleanVerse {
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

// In-memory caches (bounded to keep RAM usage small)
const chapterCache = new Map<string, CleanVerse[]>();
const MAX_CHAPTER_CACHE = 400;

let lugandaBiblePromise: Promise<LugandaBook[]> | null = null;
let lugandaBibleCache: LugandaBook[] | null = null;

function cleanVerseText(raw: string): string {
  return String(raw || '')
    // Remove Strong's concordance numbers <S>1234</S>
    .replace(/<S>[^<]*<\/S>/gi, '')
    // Remove superscript footnote markers <sup>...</sup>
    .replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, '')
    // Replace line breaks with spaces
    .replace(/<br\s*\/?>/gi, ' ')
    // Strip all remaining HTML tags (<mark>, <i>, <b>, etc.)
    .replace(/<[^>]+>/g, '')
    // Decode common HTML entities
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    // Normalize whitespace & stray opening quote from imported JSON
    .replace(/\s+/g, ' ')
    .trim();
}

async function getLugandaBible(): Promise<LugandaBook[]> {
  if (lugandaBibleCache) return lugandaBibleCache;
  if (!lugandaBiblePromise) {
    lugandaBiblePromise = (async () => {
      const resp = await fetch(LUGANDA_JSON_URL);
      if (!resp.ok) {
        throw new Error(`Unable to download Luganda Bible (${resp.status}).`);
      }
      const rawText = (await resp.text()).replace(/^\uFEFF/, '');
      const parsed = JSON.parse(rawText) as LugandaBook[];
      if (!Array.isArray(parsed) || parsed.length < 66) {
        throw new Error('Unexpected Luganda Bible format.');
      }
      lugandaBibleCache = parsed;
      return parsed;
    })().catch((err) => {
      lugandaBiblePromise = null;
      throw err;
    });
  }
  return lugandaBiblePromise;
}

function setChapterCache(key: string, verses: CleanVerse[]) {
  if (chapterCache.size >= MAX_CHAPTER_CACHE) {
    const firstKey = chapterCache.keys().next().value;
    if (firstKey) chapterCache.delete(firstKey);
  }
  chapterCache.set(key, verses);
}

export function createBibleRouter(): express.Router {
  const router = express.Router();

  router.get('/versions', (_req, res) => {
    res.json({ versions: SUPPORTED_BIBLE_VERSIONS });
  });

  router.get('/chapter', async (req, res) => {
    const rawVersion = String(req.query['version'] || 'KJV').toUpperCase();
    const version = VERSION_MAP.get(rawVersion);
    if (!version) {
      res.status(400).json({ error: 'Unsupported Bible version.' });
      return;
    }

    const bookNum = Math.floor(Number(req.query['book']));
    const chapterNum = Math.floor(Number(req.query['chapter']));
    if (!Number.isFinite(bookNum) || bookNum < 1 || bookNum > 66) {
      res.status(400).json({ error: 'Book number must be between 1 and 66.' });
      return;
    }
    if (!Number.isFinite(chapterNum) || chapterNum < 1 || chapterNum > 150) {
      res.status(400).json({ error: 'Chapter number must be between 1 and 150.' });
      return;
    }

    const cacheKey = `${version.code}:${bookNum}:${chapterNum}`;
    const cached = chapterCache.get(cacheKey);
    if (cached) {
      res.json({
        version: version.code,
        book: bookNum,
        chapter: chapterNum,
        verses: cached,
      });
      return;
    }

    try {
      if (version.code === 'LUG') {
        const books = await getLugandaBible();
        const book = books[bookNum - 1];
        const ch = book?.chapters?.[chapterNum - 1];
        if (!ch || ch.length === 0) {
          res.status(404).json({ error: 'Chapter not found in Luganda Bible.' });
          return;
        }
        const verses: CleanVerse[] = ch.map((text, idx) => ({
          verse: idx + 1,
          text: cleanVerseText(text),
        }));
        setChapterCache(cacheKey, verses);
        res.json({
          version: version.code,
          book: bookNum,
          chapter: chapterNum,
          bookName: book.name,
          verses,
        });
        return;
      }

      const apiUrl = `https://bolls.life/get-text/${encodeURIComponent(
        version.apiCode
      )}/${bookNum}/${chapterNum}/`;
      const resp = await fetch(apiUrl);
      if (!resp.ok) {
        res.status(502).json({ error: `Could not load ${version.code} chapter right now.` });
        return;
      }
      const data = (await resp.json()) as Array<{ verse?: number; text?: string }>;
      if (!Array.isArray(data) || data.length === 0) {
        res.status(404).json({ error: 'Chapter not found for this translation.' });
        return;
      }
      const verses: CleanVerse[] = data
        .filter((v) => typeof v.verse === 'number' && typeof v.text === 'string')
        .map((v) => ({
          verse: v.verse as number,
          text: cleanVerseText(v.text as string),
        }));

      setChapterCache(cacheKey, verses);
      res.json({
        version: version.code,
        book: bookNum,
        chapter: chapterNum,
        verses,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Bible service unavailable.',
      });
    }
  });

  router.get('/search', async (req, res) => {
    const rawVersion = String(req.query['version'] || 'KJV').toUpperCase();
    const version = VERSION_MAP.get(rawVersion);
    if (!version) {
      res.status(400).json({ error: 'Unsupported Bible version.' });
      return;
    }

    const q = String(req.query['q'] || '').trim();
    if (q.length < 2 || q.length > 80) {
      res.status(400).json({ error: 'Search query must be 2–80 characters.' });
      return;
    }

    try {
      if (version.code === 'LUG') {
        const books = await getLugandaBible();
        const needle = q.toLowerCase();
        const hits: SearchHit[] = [];
        for (let b = 0; b < books.length && hits.length < 40; b++) {
          const chaps = books[b].chapters;
          for (let c = 0; c < chaps.length && hits.length < 40; c++) {
            const verses = chaps[c];
            for (let v = 0; v < verses.length && hits.length < 40; v++) {
              const cleaned = cleanVerseText(verses[v]);
              if (cleaned.toLowerCase().includes(needle)) {
                hits.push({
                  book: b + 1,
                  chapter: c + 1,
                  verse: v + 1,
                  text: cleaned,
                  translation: 'LUG',
                });
              }
            }
          }
        }
        res.json({ version: 'LUG', query: q, results: hits });
        return;
      }

      const apiUrl = `https://bolls.life/v2/find/${encodeURIComponent(
        version.apiCode
      )}?search=${encodeURIComponent(q)}&match_case=false&match_whole=false`;
      const resp = await fetch(apiUrl);
      if (!resp.ok) {
        res.status(502).json({ error: 'Bible search service returned an error.' });
        return;
      }
      const data = (await resp.json()) as {
        results?: Array<{ book?: number; chapter?: number; verse?: number; text?: string }>;
      };
      const rawResults = Array.isArray(data.results) ? data.results.slice(0, 40) : [];
      const hits: SearchHit[] = rawResults
        .filter(
          (r) =>
            typeof r.book === 'number' &&
            typeof r.chapter === 'number' &&
            typeof r.verse === 'number' &&
            typeof r.text === 'string'
        )
        .map((r) => ({
          book: r.book as number,
          chapter: r.chapter as number,
          verse: r.verse as number,
          text: cleanVerseText(r.text as string),
          translation: version.code,
        }));

      res.json({ version: version.code, query: q, results: hits });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Bible search unavailable.',
      });
    }
  });

  return router;
}
