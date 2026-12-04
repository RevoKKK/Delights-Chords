const NOTES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTES_FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const NOTE_INDEX = {
  'C': 0, 'B#': 0,
  'C#': 1, 'Db': 1,
  'D': 2,
  'D#': 3, 'Eb': 3,
  'E': 4, 'Fb': 4,
  'F': 5, 'E#': 5,
  'F#': 6, 'Gb': 6,
  'G': 7,
  'G#': 8, 'Ab': 8,
  'A': 9,
  'A#': 10, 'Bb': 10,
  'B': 11, 'Cb': 11
};

const FLAT_KEYS = new Set([
  'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb',
  'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm'
]);

const CHORD_RE = /^([A-G][#b]?)((?:maj|min|m|M|dim|aug|sus|add|alt|\+|°|ø|Δ|-)?(?:[0-9]{1,2})?(?:\/9)?(?:(?:[#b-]|add|sus|maj|min|dim|aug|no)[0-9]{1,2}|alt|sus)*(?:\([^)]+\))?[+]?)(\/([A-G][#b]?))?$/;

const NON_CHORD_TOKENS = new Set(['N.C.', 'NC', '|', '||', ':|', '|:', '/', '-', 'x', 'X']);

const SECTION_HEADING_RE = /^(?:(?:guitar|acoustic|electric|piano|bass|drum|final|last|first|second|third|soft|quiet|heavy|slow|fast)\s+)?(?:intro|verse|pre-?chorus|chorus|bridge|outro|solo|interlude|instrumental|hook|tag|ending|refrain|coda|turnaround|riff|breakdown|part)(?:\s+(?:\d+[a-z]?|[A-D]\b|x\d+|\(\d+x\)|\(x\d+\)))*(?:\s*\([^)]{1,18}\))?\s*:?$/i;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shiftNote(note, semitones, preferFlat) {
  const idx = NOTE_INDEX[note];
  if (idx === undefined) return note;
  const next = ((idx + semitones) % 12 + 12) % 12;
  return preferFlat ? NOTES_FLAT[next] : NOTES_SHARP[next];
}

function isSectionHeadingLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.length > 32 || trimmed.includes('[')) return false;
  return SECTION_HEADING_RE.test(trimmed);
}

export function isTabLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || !trimmed.includes('|')) return false;
  if (!/--|\d/.test(trimmed)) return false;
  return /^(?:[A-Ga-g][#b]?\s*)?\|[-0-9hHpPbBrR/\\~^xX()sStTvV*.\s|]+$/.test(trimmed);
}

export function isChordToken(token) {
  const clean = token.trim();
  if (!clean) return false;
  if (NON_CHORD_TOKENS.has(clean)) return true;
  if (/^\(\d+x\)$/i.test(clean) || /^x\d+$/i.test(clean)) return true;
  return CHORD_RE.test(clean);
}

export function isPlayableChord(token) {
  const clean = token.trim();
  if (!clean || NON_CHORD_TOKENS.has(clean)) return false;
  return CHORD_RE.test(clean);
}

export function transposeKey(key, semitones = 0) {
  if (!key) return '';
  const trimmed = key.trim();
  if (!semitones) return trimmed;
  const m = trimmed.match(/^([A-G][#b]?)(m?)$/);
  if (!m) return trimmed;
  const [, root, minor] = m;
  const preferFlat = root.includes('b') || FLAT_KEYS.has(trimmed);
  const shifted = shiftNote(root, semitones, preferFlat);
  const candidate = shifted + minor;
  if (FLAT_KEYS.has(candidate)) return candidate;
  const sharpShift = shiftNote(root, semitones, false) + minor;
  const flatShift = shiftNote(root, semitones, true) + minor;
  return FLAT_KEYS.has(flatShift) ? flatShift : sharpShift;
}

export function shouldUseFlats(key, semitones = 0) {
  if (!key) return false;
  const effective = transposeKey(key, semitones);
  return FLAT_KEYS.has(effective) || effective.includes('b');
}

export function transposeChord(chord, semitones = 0, preferFlat = false) {
  const clean = chord.trim();
  if (!clean || !semitones || NON_CHORD_TOKENS.has(clean)) return clean;

  const match = clean.match(CHORD_RE);
  if (!match) return clean;

  const [, root, quality = '', , bass] = match;
  const newRoot = shiftNote(root, semitones, preferFlat);
  const newBass = bass ? '/' + shiftNote(bass, semitones, preferFlat) : '';
  return newRoot + quality + newBass;
}

export function getChordsForKey(key = 'G') {
  const m = (key || 'G').trim().match(/^([A-G][#b]?)(m?)$/);
  if (!m) return ['G', 'C', 'D', 'Em', 'Am', 'Bm', 'D7'];

  const [, root, isMinor] = m;
  const useFlat = FLAT_KEYS.has(key) || root.includes('b');

  if (isMinor) {
    const offsets = [
      [0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [7, '7'], [8, ''], [10, ''], [5, '']
    ];
    return offsets.map(([st, q]) => shiftNote(root, st, useFlat) + q);
  }

  const offsets = [
    [0, ''], [5, ''], [7, ''], [9, 'm'], [2, 'm'], [4, 'm'], [7, '7'], [5, 'm']
  ];
  return offsets.map(([st, q]) => shiftNote(root, st, useFlat) + q);
}

export function parseChordPro(text = '', semitones = 0, preferFlat = false) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const parsed = [];
  const chordsSet = new Set();

  let inTab = false;
  let tabLines = [];
  let autoTabLines = [];

  const flushAutoTab = () => {
    if (autoTabLines.length) {
      parsed.push({ type: 'tab', lines: autoTabLines });
      autoTabLines = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (inTab) {
      if (/^\{(?:eot|end_of_tab|\/tab)\}$/i.test(trimmed)) {
        if (tabLines.length) parsed.push({ type: 'tab', lines: tabLines });
        tabLines = [];
        inTab = false;
      } else {
        tabLines.push(rawLine);
      }
      continue;
    }

    if (/^\{(?:sot|start_of_tab|tab)\}$/i.test(trimmed)) {
      flushAutoTab();
      inTab = true;
      tabLines = [];
      continue;
    }

    if (isTabLine(rawLine)) {
      autoTabLines.push(rawLine);
      continue;
    }

    flushAutoTab();

    if (!trimmed) {
      parsed.push({ type: 'empty' });
      continue;
    }

    const commentMatch = trimmed.match(/^\{(?:c|comment)\s*:\s*(.+?)\}$/i);
    if (commentMatch) {
      parsed.push({ type: 'comment', text: commentMatch[1].trim() });
      continue;
    }

    if (/^\{(?:eoc|end_of_chorus|eov|end_of_verse)\}$/i.test(trimmed)) {
      continue;
    }
    if (/^\{(?:soc|start_of_chorus)\}$/i.test(trimmed)) {
      parsed.push({ type: 'section', text: 'Chorus' });
      continue;
    }
    if (/^\{(?:sov|start_of_verse)\}$/i.test(trimmed)) {
      parsed.push({ type: 'section', text: 'Verse' });
      continue;
    }

    const braceSection = trimmed.match(/^\{([^{}:]+)\}$/);
    if (braceSection) {
      parsed.push({ type: 'section', text: braceSection[1].trim() });
      continue;
    }

    if (/^\{[a-z_]+\s*:\s*.*\}$/i.test(trimmed)) {
      continue;
    }

    const bracketSection = trimmed.match(/^\[([^\]]+)\]$/);
    if (bracketSection && !isChordToken(bracketSection[1])) {
      parsed.push({ type: 'section', text: bracketSection[1].trim() });
      continue;
    }

    const tokenRe = /\[([^\]]+)\]/g;
    if (!tokenRe.test(rawLine)) {
      parsed.push({
        type: 'line',
        hasChords: false,
        chordOnly: false,
        segments: [{ chord: '', lyric: rawLine }]
      });
      continue;
    }

    tokenRe.lastIndex = 0;
    const segments = [];
    let lastIndex = 0;
    let currentChord = '';
    let match;

    while ((match = tokenRe.exec(rawLine)) !== null) {
      const lyricPart = rawLine.slice(lastIndex, match.index);
      if (currentChord) {
        segments.push({ chord: currentChord, lyric: lyricPart });
      } else if (lyricPart.length > 0) {
        segments.push({ chord: '', lyric: lyricPart });
      }

      const rawChord = match[1].trim();
      const finalChord = transposeChord(rawChord, semitones, preferFlat);
      if (isPlayableChord(finalChord)) {
        chordsSet.add(finalChord);
      }
      currentChord = finalChord;
      lastIndex = tokenRe.lastIndex;
    }

    const tail = rawLine.slice(lastIndex);
    segments.push({ chord: currentChord, lyric: tail });

    const chordOnly = segments.every(s => !s.lyric.trim());
    parsed.push({
      type: 'line',
      hasChords: true,
      chordOnly,
      segments: chordOnly ? segments.filter(s => s.chord) : segments
    });
  }

  if (inTab && tabLines.length) {
    parsed.push({ type: 'tab', lines: tabLines });
  }
  flushAutoTab();

  return {
    lines: parsed,
    chords: Array.from(chordsSet)
  };
}

export function renderSongHtml(text = '', semitones = 0, preferFlat = false) {
  const { lines, chords } = parseChordPro(text, semitones, preferFlat);
  const parts = [];

  for (const item of lines) {
    if (item.type === 'empty') {
      parts.push('<div class="empty-line"></div>');
      continue;
    }

    if (item.type === 'tab') {
      parts.push(`<pre class="tab-block">${escapeHtml(item.lines.join('\n'))}</pre>`);
      continue;
    }

    if (item.type === 'section') {
      parts.push(`<div class="section-heading">${escapeHtml(item.text)}</div>`);
      continue;
    }

    if (item.type === 'comment') {
      parts.push(`<div class="comment-line">${escapeHtml(item.text)}</div>`);
      continue;
    }

    if (!item.hasChords) {
      const lyric = escapeHtml(item.segments[0]?.lyric || '');
      parts.push(`<div class="song-line"><span class="lyric-text">${lyric}</span></div>`);
      continue;
    }

    if (item.chordOnly) {
      const chips = item.segments.map(seg => {
        const safe = escapeHtml(seg.chord);
        const playable = isPlayableChord(seg.chord);
        const attrs = playable ? ` data-chord="${safe}" role="button" tabindex="0"` : '';
        return `<span class="chord-label"${attrs}>${safe}</span>`;
      }).join('');
      parts.push(`<div class="song-line chord-only">${chips}</div>`);
      continue;
    }

    const segHtml = item.segments.map(seg => {
      const hasChord = Boolean(seg.chord);
      const safeChord = escapeHtml(seg.chord);
      const safeLyric = escapeHtml(seg.lyric);
      const playable = hasChord && isPlayableChord(seg.chord);
      const attrs = playable ? ` data-chord="${safeChord}" role="button" tabindex="0"` : '';

      const chordSpan = hasChord
        ? `<span class="chord-label"${attrs}>${safeChord}</span>`
        : `<span class="chord-label empty-chord" aria-hidden="true">&nbsp;</span>`;

      return `<span class="chord-segment">${chordSpan}<span class="lyric-text">${safeLyric || '&nbsp;'}</span></span>`;
    }).join('');

    parts.push(`<div class="song-line">${segHtml}</div>`);
  }

  return {
    html: parts.join(''),
    chords
  };
}

function isLikelyChordLine(line, allowAmbiguousSingle = false) {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^[\[{].*[\]}]$/.test(trimmed)) return false;
  if (isTabLine(line)) return false;

  const tokens = trimmed.split(/\s+/);
  let validCount = 0;
  let playableCount = 0;

  for (const tok of tokens) {
    if (isChordToken(tok)) {
      validCount++;
      if (isPlayableChord(tok)) playableCount++;
    }
  }

  if (playableCount === 0) return false;
  if (tokens.length === 1) {
    if (!allowAmbiguousSingle && /^(A|Am)$/.test(trimmed) && line === trimmed) {
      return false;
    }
    return validCount === 1;
  }
  return validCount / tokens.length >= 0.8;
}

function splitGraphemes(str) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(str), s => s.segment);
  }
  return Array.from(str);
}

function mergeChordAndLyricLine(chordLine, lyricLine) {
  const expandedChords = chordLine.replace(/\t/g, '    ');
  const expandedLyrics = lyricLine.replace(/\t/g, '    ');

  const chordMatches = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(expandedChords)) !== null) {
    chordMatches.push({ chord: m[0], index: m.index });
  }

  const graphemes = splitGraphemes(expandedLyrics);

  for (let i = chordMatches.length - 1; i >= 0; i--) {
    const { chord, index } = chordMatches[i];
    const tag = `[${chord}]`;
    if (index >= graphemes.length) {
      if (graphemes.length > 0 && graphemes[graphemes.length - 1] !== ' ') {
        graphemes.push(' ');
      }
      graphemes.push(tag);
    } else {
      graphemes.splice(index, 0, tag);
    }
  }

  return graphemes.join('');
}

export function convertChordsOverLyrics(rawText = '') {
  const lines = String(rawText).replace(/\r\n?/g, '\n').split('\n');
  const output = [];
  let inTab = false;

  for (let i = 0; i < lines.length; i++) {
    const current = lines[i];
    const trimmed = current.trim();

    if (inTab) {
      output.push(current);
      if (/^\{(?:eot|end_of_tab|\/tab)\}$/i.test(trimmed)) {
        inTab = false;
      }
      continue;
    }

    if (/^\{(?:sot|start_of_tab|tab)\}$/i.test(trimmed)) {
      inTab = true;
      output.push(current);
      continue;
    }

    if (isTabLine(current)) {
      output.push(current);
      continue;
    }

    const headerBracket = trimmed.match(/^\[([^\]]+)\]$/);
    if (headerBracket && !isChordToken(headerBracket[1])) {
      output.push(`{${headerBracket[1].trim()}}`);
      continue;
    }

    if (isSectionHeadingLine(trimmed)) {
      output.push(`{${trimmed.replace(/:$/, '').trim()}}`);
      continue;
    }

    if (/\[[^\]]+\]/.test(current)) {
      output.push(current);
      continue;
    }

    const next = lines[i + 1];
    const nextTrimmed = next ? next.trim() : '';
    const nextIsLyric =
      next !== undefined &&
      Boolean(nextTrimmed) &&
      !/^[\[{]/.test(nextTrimmed) &&
      !isTabLine(next) &&
      !isSectionHeadingLine(nextTrimmed) &&
      !isLikelyChordLine(next, false);

    if (isLikelyChordLine(current, nextIsLyric)) {
      if (nextIsLyric) {
        output.push(mergeChordAndLyricLine(current, next));
        i++;
      } else {
        const chordLine = trimmed.split(/\s+/).map(tok => `[${tok}]`).join(' ');
        output.push(chordLine);
      }
      continue;
    }

    output.push(current);
  }

  return output.join('\n');
}

export function extractPlainLyrics(text = '') {
  const withoutExplicitTabs = String(text)
    .replace(/\{(?:sot|start_of_tab|tab)\}[\s\S]*?\{(?:eot|end_of_tab|\/tab)\}/gi, ' ');

  return withoutExplicitTabs
    .split(/\r?\n/)
    .filter(line => !isTabLine(line))
    .join(' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}