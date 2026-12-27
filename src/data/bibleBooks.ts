import { BibleTranslation } from '../types/broadcast';

export interface BibleVersionInfo {
  code: BibleTranslation;
  name: string;
  label: string;
  language: 'en' | 'lg';
}

export const BIBLE_VERSIONS: BibleVersionInfo[] = [
  { code: 'KJV', name: 'King James Version', label: 'KJV', language: 'en' },
  { code: 'NKJV', name: 'New King James Version', label: 'NKJV', language: 'en' },
  { code: 'MSG', name: 'The Message', label: 'MSG', language: 'en' },
  { code: 'LUG', name: 'Luganda (Bayibuli Entukuvu)', label: 'Luganda', language: 'lg' },
  { code: 'ASV', name: 'American Standard Version', label: 'ASV', language: 'en' },
  { code: 'AMP', name: 'Amplified Bible', label: 'AMP', language: 'en' },
  { code: 'ESV', name: 'English Standard Version', label: 'ESV', language: 'en' },
  { code: 'NLT', name: 'New Living Translation', label: 'NLT', language: 'en' },
  { code: 'CSB', name: 'Christian Standard Bible', label: 'CSB', language: 'en' },
  { code: 'NASB', name: 'New American Standard Bible', label: 'NASB', language: 'en' },
  { code: 'WEB', name: 'World English Bible', label: 'WEB', language: 'en' },
  { code: 'GNT', name: 'Good News Translation', label: 'GNT', language: 'en' },
  { code: 'BSB', name: 'Berean Standard Bible', label: 'BSB', language: 'en' },
];

export interface BibleBookMeta {
  id: number;
  name: string;
  lgName: string;
  chapters: number;
  testament: 'OT' | 'NT';
  aliases: string[];
}

export const BIBLE_BOOKS: BibleBookMeta[] = [
  { id: 1, name: 'Genesis', lgName: 'Olubereberye', chapters: 50, testament: 'OT', aliases: ['gen', 'ge', 'gn', 'olubereberye'] },
  { id: 2, name: 'Exodus', lgName: 'Okuva', chapters: 40, testament: 'OT', aliases: ['exod', 'ex', 'okuva'] },
  { id: 3, name: 'Leviticus', lgName: 'Ebyabaleevi', chapters: 27, testament: 'OT', aliases: ['lev', 'lv', 'ebyabaleevi'] },
  { id: 4, name: 'Numbers', lgName: 'Okubala', chapters: 36, testament: 'OT', aliases: ['num', 'nm', 'okubala'] },
  { id: 5, name: 'Deuteronomy', lgName: 'Ekyamateeka', chapters: 34, testament: 'OT', aliases: ['deut', 'dt', 'ekyamateeka'] },
  { id: 6, name: 'Joshua', lgName: 'Yoswa', chapters: 24, testament: 'OT', aliases: ['josh', 'jos', 'yoswa'] },
  { id: 7, name: 'Judges', lgName: 'Ekyabalamuzi', chapters: 21, testament: 'OT', aliases: ['judg', 'jdg', 'ekyabalamuzi'] },
  { id: 8, name: 'Ruth', lgName: 'Luusi', chapters: 4, testament: 'OT', aliases: ['ru', 'luusi'] },
  { id: 9, name: '1 Samuel', lgName: '1 Samwiri', chapters: 31, testament: 'OT', aliases: ['1sam', '1sm', '1 samwiri'] },
  { id: 10, name: '2 Samuel', lgName: '2 Samwiri', chapters: 24, testament: 'OT', aliases: ['2sam', '2sm', '2 samwiri'] },
  { id: 11, name: '1 Kings', lgName: '1 Bassekabaka', chapters: 22, testament: 'OT', aliases: ['1kgs', '1ki', '1 bassekabaka'] },
  { id: 12, name: '2 Kings', lgName: '2 Bassekabaka', chapters: 25, testament: 'OT', aliases: ['2kgs', '2ki', '2 bassekabaka'] },
  { id: 13, name: '1 Chronicles', lgName: '1 Ebyomumirembe', chapters: 29, testament: 'OT', aliases: ['1chr', '1ch'] },
  { id: 14, name: '2 Chronicles', lgName: '2 Ebyomumirembe', chapters: 36, testament: 'OT', aliases: ['2chr', '2ch'] },
  { id: 15, name: 'Ezra', lgName: 'Ezera', chapters: 10, testament: 'OT', aliases: ['ezr', 'ezera'] },
  { id: 16, name: 'Nehemiah', lgName: 'Nekkemiya', chapters: 13, testament: 'OT', aliases: ['neh', 'ne', 'nekkemiya'] },
  { id: 17, name: 'Esther', lgName: 'Eseza', chapters: 10, testament: 'OT', aliases: ['est', 'eseza'] },
  { id: 18, name: 'Job', lgName: 'Yobu', chapters: 42, testament: 'OT', aliases: ['jb', 'yobu'] },
  { id: 19, name: 'Psalms', lgName: 'Zabbuli', chapters: 150, testament: 'OT', aliases: ['psalm', 'ps', 'psa', 'zabbuli', 'zab'] },
  { id: 20, name: 'Proverbs', lgName: 'Engero', chapters: 31, testament: 'OT', aliases: ['prov', 'pr', 'engero'] },
  { id: 21, name: 'Ecclesiastes', lgName: 'Omubuulizi', chapters: 12, testament: 'OT', aliases: ['eccl', 'ecc', 'omubuulizi'] },
  { id: 22, name: 'Song of Solomon', lgName: 'Oluyimba lwa Sulemaani', chapters: 8, testament: 'OT', aliases: ['song', 'sos', 'cant'] },
  { id: 23, name: 'Isaiah', lgName: 'Isaaya', chapters: 66, testament: 'OT', aliases: ['isa', 'is', 'isaaya'] },
  { id: 24, name: 'Jeremiah', lgName: 'Yeremiya', chapters: 52, testament: 'OT', aliases: ['jer', 'je', 'yeremiya'] },
  { id: 25, name: 'Lamentations', lgName: 'Okukungubaga', chapters: 5, testament: 'OT', aliases: ['lam', 'la'] },
  { id: 26, name: 'Ezekiel', lgName: 'Ezeekyeri', chapters: 48, testament: 'OT', aliases: ['ezek', 'ez', 'ezeekyeri'] },
  { id: 27, name: 'Daniel', lgName: 'Danyeri', chapters: 12, testament: 'OT', aliases: ['dan', 'da', 'danyeri'] },
  { id: 28, name: 'Hosea', lgName: 'Koseya', chapters: 14, testament: 'OT', aliases: ['hos', 'ho', 'koseya'] },
  { id: 29, name: 'Joel', lgName: 'Yoweeri', chapters: 3, testament: 'OT', aliases: ['jl', 'yoweeri'] },
  { id: 30, name: 'Amos', lgName: 'Amosi', chapters: 9, testament: 'OT', aliases: ['am', 'amosi'] },
  { id: 31, name: 'Obadiah', lgName: 'Obadiya', chapters: 1, testament: 'OT', aliases: ['obad', 'ob'] },
  { id: 32, name: 'Jonah', lgName: 'Yona', chapters: 4, testament: 'OT', aliases: ['jon', 'yona'] },
  { id: 33, name: 'Micah', lgName: 'Mikka', chapters: 7, testament: 'OT', aliases: ['mic', 'mikka'] },
  { id: 34, name: 'Nahum', lgName: 'Nakumu', chapters: 3, testament: 'OT', aliases: ['nah', 'na'] },
  { id: 35, name: 'Habakkuk', lgName: 'Kaabakuuku', chapters: 3, testament: 'OT', aliases: ['hab'] },
  { id: 36, name: 'Zephaniah', lgName: 'Zeffaniya', chapters: 3, testament: 'OT', aliases: ['zeph', 'zep'] },
  { id: 37, name: 'Haggai', lgName: 'Kaggayi', chapters: 2, testament: 'OT', aliases: ['hag'] },
  { id: 38, name: 'Zechariah', lgName: 'Zekkariya', chapters: 14, testament: 'OT', aliases: ['zech', 'zec', 'zekkariya'] },
  { id: 39, name: 'Malachi', lgName: 'Malaki', chapters: 4, testament: 'OT', aliases: ['mal', 'malaki'] },
  { id: 40, name: 'Matthew', lgName: 'Matayo', chapters: 28, testament: 'NT', aliases: ['matt', 'mt', 'matayo'] },
  { id: 41, name: 'Mark', lgName: 'Makko', chapters: 16, testament: 'NT', aliases: ['mk', 'mr', 'makko'] },
  { id: 42, name: 'Luke', lgName: 'Lukka', chapters: 24, testament: 'NT', aliases: ['lk', 'lu', 'lukka'] },
  { id: 43, name: 'John', lgName: 'Yokaana', chapters: 21, testament: 'NT', aliases: ['jn', 'jhn', 'yokaana'] },
  { id: 44, name: 'Acts', lgName: 'Ebikolwa by’Abatume', chapters: 28, testament: 'NT', aliases: ['act', 'ac', 'ebikolwa'] },
  { id: 45, name: 'Romans', lgName: 'Abaruumi', chapters: 16, testament: 'NT', aliases: ['rom', 'ro', 'abaruumi'] },
  { id: 46, name: '1 Corinthians', lgName: '1 Abakkolinso', chapters: 16, testament: 'NT', aliases: ['1cor', '1co', '1 abakkolinso'] },
  { id: 47, name: '2 Corinthians', lgName: '2 Abakkolinso', chapters: 13, testament: 'NT', aliases: ['2cor', '2co', '2 abakkolinso'] },
  { id: 48, name: 'Galatians', lgName: 'Abaggalatiya', chapters: 6, testament: 'NT', aliases: ['gal', 'ga', 'abaggalatiya'] },
  { id: 49, name: 'Ephesians', lgName: 'Abaefeso', chapters: 6, testament: 'NT', aliases: ['eph', 'abaefeso'] },
  { id: 50, name: 'Philippians', lgName: 'Abafiripi', chapters: 4, testament: 'NT', aliases: ['phil', 'php', 'abafiripi'] },
  { id: 51, name: 'Colossians', lgName: 'Abakkolosaayi', chapters: 4, testament: 'NT', aliases: ['col', 'abakkolosaayi'] },
  { id: 52, name: '1 Thessalonians', lgName: '1 Abassessaloniika', chapters: 5, testament: 'NT', aliases: ['1thess', '1th'] },
  { id: 53, name: '2 Thessalonians', lgName: '2 Abassessaloniika', chapters: 3, testament: 'NT', aliases: ['2thess', '2th'] },
  { id: 54, name: '1 Timothy', lgName: '1 Timoseewo', chapters: 6, testament: 'NT', aliases: ['1tim', '1ti', '1 timoseewo'] },
  { id: 55, name: '2 Timothy', lgName: '2 Timoseewo', chapters: 4, testament: 'NT', aliases: ['2tim', '2ti', '2 timoseewo'] },
  { id: 56, name: 'Titus', lgName: 'Tito', chapters: 3, testament: 'NT', aliases: ['tit', 'tito'] },
  { id: 57, name: 'Philemon', lgName: 'Firemooni', chapters: 1, testament: 'NT', aliases: ['phlm', 'phm'] },
  { id: 58, name: 'Hebrews', lgName: 'Abaebbulaniya', chapters: 13, testament: 'NT', aliases: ['heb', 'abaebbulaniya'] },
  { id: 59, name: 'James', lgName: 'Yakobo', chapters: 5, testament: 'NT', aliases: ['jas', 'jm', 'yakobo'] },
  { id: 60, name: '1 Peter', lgName: '1 Peetero', chapters: 5, testament: 'NT', aliases: ['1pet', '1pe', '1 peetero'] },
  { id: 61, name: '2 Peter', lgName: '2 Peetero', chapters: 3, testament: 'NT', aliases: ['2pet', '2pe', '2 peetero'] },
  { id: 62, name: '1 John', lgName: '1 Yokaana', chapters: 5, testament: 'NT', aliases: ['1jn', '1john', '1 yokaana'] },
  { id: 63, name: '2 John', lgName: '2 Yokaana', chapters: 1, testament: 'NT', aliases: ['2jn', '2john'] },
  { id: 64, name: '3 John', lgName: '3 Yokaana', chapters: 1, testament: 'NT', aliases: ['3jn', '3john'] },
  { id: 65, name: 'Jude', lgName: 'Yuda', chapters: 1, testament: 'NT', aliases: ['jud', 'yuda'] },
  { id: 66, name: 'Revelation', lgName: 'Okubikkulirwa', chapters: 22, testament: 'NT', aliases: ['rev', 're', 'okubikkulirwa'] },
];

export function getBibleBookById(id: number): BibleBookMeta | undefined {
  return BIBLE_BOOKS.find((b) => b.id === id);
}

export interface ParsedScriptureRef {
  book: BibleBookMeta;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
}

export function parseScriptureReference(input: string): ParsedScriptureRef | null {
  const cleaned = input.trim().replace(/\s+/g, ' ');
  const m = cleaned.match(/^((?:[123]\s*)?[A-Za-z’'\s]+?)\s+(\d+)(?:\s*:\s*(\d+)(?:\s*-\s*(\d+))?)?$/);
  if (!m) return null;

  const rawBook = m[1].trim().toLowerCase();
  const rawCompact = rawBook.replace(/\s+/g, '');
  const chapter = Number(m[2]);
  const verseStart = m[3] ? Number(m[3]) : undefined;
  const verseEnd = m[4] ? Number(m[4]) : verseStart;

  const book = BIBLE_BOOKS.find((b) => {
    const en = b.name.toLowerCase();
    const lg = b.lgName.toLowerCase();
    return (
      en === rawBook ||
      en.replace(/\s+/g, '') === rawCompact ||
      lg === rawBook ||
      en.startsWith(rawBook) ||
      lg.startsWith(rawBook) ||
      b.aliases.includes(rawBook) ||
      b.aliases.includes(rawCompact)
    );
  });

  if (!book) return null;
  if (!Number.isFinite(chapter) || chapter < 1 || chapter > book.chapters) return null;

  return { book, chapter, verseStart, verseEnd };
}
