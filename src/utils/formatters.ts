export function formatTimecode(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [
    String(hrs).padStart(2, '0'),
    String(mins).padStart(2, '0'),
    String(secs).padStart(2, '0'),
  ].join(':');
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val.toFixed(val >= 100 || exp === 0 ? 0 : 1)} ${units[exp]}`;
}

export function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function parseRawLyricsToSlides(
  raw: string,
  prefix = 'ag'
): Array<{ id: string; section: string; lines: string }> {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = normalized
    .split(/\n[ \t]*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  let verseCount = 0;
  return blocks.map((block, idx) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const firstLine = lines[0] ?? '';
    const isHeader =
      /^(verse|chorus|bridge|pre-chorus|intro|outro|tag|refrain|ending|vamp|interlude)\b[\s\d:.-]*$/i.test(
        firstLine
      ) && lines.length > 1;

    if (isHeader) {
      return {
        id: `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        section: firstLine.replace(/[:.-]+$/, '').trim(),
        lines: lines.slice(1).join('\n'),
      };
    }

    verseCount += 1;
    return {
      id: `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      section: `Verse ${verseCount}`,
      lines: lines.join('\n'),
    };
  });
}

export function parseTxtSongDocument(
  content: string,
  fileName: string
): {
  title: string;
  author: string;
  keySignature?: string;
  slides: Array<{ id: string; section: string; lines: string }>;
} {
  const fallbackTitle = fileName
    .replace(/\.txt$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');

  let title = '';
  let author = '';
  let keySignature = '';
  let bodyStart = 0;

  // Read optional metadata headers at the very top of the .txt document
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const line = lines[i].trim();
    if (!line) {
      bodyStart = i + 1;
      break;
    }
    const titleMatch = line.match(/^title\s*:\s*(.+)$/i);
    const authorMatch = line.match(/^(?:author|artist|writer)\s*:\s*(.+)$/i);
    const keyMatch = line.match(/^key\s*:\s*(.+)$/i);
    if (titleMatch) {
      title = titleMatch[1].trim();
      bodyStart = i + 1;
    } else if (authorMatch) {
      author = authorMatch[1].trim();
      bodyStart = i + 1;
    } else if (keyMatch) {
      keySignature = keyMatch[1].trim();
      bodyStart = i + 1;
    } else {
      break;
    }
  }

  const body = lines.slice(bodyStart).join('\n').trim();
  const slides = parseRawLyricsToSlides(body || normalized, 'txt');

  return {
    title: title || fallbackTitle || 'Imported Song',
    author: author || 'Imported (.txt)',
    keySignature: keySignature || undefined,
    slides,
  };
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}
