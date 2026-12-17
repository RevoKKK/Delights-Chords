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

// Prefer F# over Gb (avoids mixed flats + natural B) and G#m over Abm
const FLAT_MAJOR_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db']);
const FLAT_MINOR_KEYS = new Set(['Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

const CHORD_TOKEN_RE = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/;
const VALID_SUFFIX_RE = /^(?:$|M|maj|min|m|-|dim|aug|sus[24]?|sus2sus4|add\d+|5|6|6\/9|69|7|9|11|13|alt|°|o|ø|\+|maj7|maj9|maj11|maj13|M7|M9|Δ7?|m6|m6\/9|m7|m9|m11|m13|madd9|mmaj7|m\(maj7\)|mM7|min7|min9|dim7|aug7|m7b5|m7-5|7sus4|7sus2|7b5|7#5|7b9|7#9|7alt|9sus4|\d*(?:b5|#5|b9|#9|#11|b13|sus2|sus4|add9|add11|add2|add4|\(add9\)|\(maj7\))*)$/i;
const INLINE_COMMENT_RE = /\{\s*(?:c|ci|comment|comment_italic)\s*:\s*([^{}]*?\S[^{}]*?)\s*\}/gi;

const STRUM_SVG = {
  down: '<svg class="strum-svg" viewBox="0 0 16 20" fill="none" aria-hidden="true"><path d="M8 2.5V16.5M8 16.5L3.5 11.8M8 16.5L12.5 11.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  up: '<svg class="strum-svg" viewBox="0 0 16 20" fill="none" aria-hidden="true"><path d="M8 17.5V3.5M8 3.5L3.5 8.2M8 3.5L12.5 8.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  mute: '<svg class="strum-svg" viewBox="0 0 16 20" fill="none" aria-hidden="true"><path d="M4.2 6.2L11.8 13.8M11.8 6.2L4.2 13.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  rest: '<svg class="strum-svg" viewBox="0 0 16 20" fill="none" aria-hidden="true"><circle cx="8" cy="10" r="1.8" fill="currentColor"/></svg>'
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanInvisibleBarChars(line) {
  return String(line || '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/｜/g, '|');
}

function expandTabs(line, tabSize = 4) {
  const str = String(line || '');
  if (!str.includes('\t')) return str;
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\t') {
      const spaces = tabSize - (out.length % tabSize);
      out += ' '.repeat(spaces);
    } else {
      out += ch;
    }
  }
  return out;
}

function parseKeyParts(key) {
  const clean = String(key || '').trim();
  const m = clean.match(/^([A-G][#b]?)(m)?$/);
  if (!m) return null;
  return { root: m[1], isMinor: Boolean(m[2]) };
}

function transposeNote(note, semitones, useFlats = false) {
  const idx = NOTE_INDEX[note];
  if (idx === undefined) return note;
  const next = ((idx + semitones) % 12 + 12) % 12;
  return (useFlats ? NOTES_FLAT : NOTES_SHARP)[next];
}

export function transposeKey(key, semitones = 0) {
  const clean = String(key || '').trim();
  if (!clean || !semitones) return clean;
  const parts = parseKeyParts(clean);
  if (!parts) return clean;

  const idx = NOTE_INDEX[parts.root];
  if (idx === undefined) return clean;
  const nextIdx = ((idx + semitones) % 12 + 12) % 12;

  const sharpCandidate = NOTES_SHARP[nextIdx] + (parts.isMinor ? 'm' : '');
  const flatCandidate = NOTES_FLAT[nextIdx] + (parts.isMinor ? 'm' : '');

  const preferFlat = parts.isMinor
    ? FLAT_MINOR_KEYS.has(flatCandidate)
    : FLAT_MAJOR_KEYS.has(flatCandidate);

  return preferFlat ? flatCandidate : sharpCandidate;
}

export function shouldUseFlats(originalKey, semitones = 0) {
  const effective = transposeKey(originalKey, semitones);
  if (!effective) return false;
  return FLAT_MAJOR_KEYS.has(effective) || FLAT_MINOR_KEYS.has(effective);
}

export function isPlayableChord(symbol) {
  const clean = String(symbol || '').trim();
  if (!clean) return false;
  if (/^(?:N\.?C\.?|%|-+|x\d+|\d+x)$/i.test(clean)) return false;
  const m = clean.match(CHORD_TOKEN_RE);
  if (!m) return false;
  if (NOTE_INDEX[m[1]] === undefined) return false;
  if (m[3] && NOTE_INDEX[m[3]] === undefined) return false;
  return VALID_SUFFIX_RE.test(m[2].trim());
}

// Parse chord articulations: [G*] (single strum), [Gx]/[G!] (strum & mute), [N.C.] (stop)
export function parseChordToken(rawToken) {
  const clean = String(rawToken || '').trim();
  if (!clean) {
    return { base: '', art: '', suffixChar: '', playable: false };
  }
  if (/^N\.?C\.?$/i.test(clean)) {
    return { base: 'N.C.', art: 'nc', suffixChar: '', playable: false };
  }

  const artMatch = clean.match(/^(.+?)(\*|!|[xX])$/);
  if (artMatch) {
    const candidateBase = artMatch[1].trim();
    if (isPlayableChord(candidateBase)) {
      return {
        base: candidateBase,
        art: artMatch[2] === '*' ? 'strum' : 'mute',
        suffixChar: artMatch[2],
        playable: true
      };
    }
  }

  return {
    base: clean,
    art: '',
    suffixChar: '',
    playable: isPlayableChord(clean)
  };
}

export function transposeChord(chord, semitones = 0, useFlats = false) {
  const clean = String(chord || '').trim();
  if (!clean || !semitones || !isPlayableChord(clean)) return clean;
  const m = clean.match(CHORD_TOKEN_RE);
  if (!m) return clean;

  const newRoot = transposeNote(m[1], semitones, useFlats);
  const suffix = m[2] || '';
  const newBass = m[3] ? `/${transposeNote(m[3], semitones, useFlats)}` : '';
  return `${newRoot}${suffix}${newBass}`;
}

// Permanently transpose all playable [Chord] tokens in song content while leaving tabs & directives untouched
export function transposeSongContent(content, semitones = 0, useFlats = false) {
  if (!semitones) return String(content || '');
  const lines = String(content || '').replace(/\r\n?/g, '\n').split('\n');
  let inTab = false;

  return lines.map(line => {
    const trimmed = line.trim();
    if (inTab) {
      if (/^\{\s*(?:eot|end_of_tab|\/tab)\s*\}$/i.test(trimmed)) inTab = false;
      return line;
    }
    if (/^\{\s*(?:sot|start_of_tab|tab)\s*\}$/i.test(trimmed)) {
      inTab = true;
      return line;
    }
    if (isTabLine(line) || /^\{[^{}]+\}$/.test(trimmed)) {
      return line;
    }

    return line.replace(/\[([^\]]+)\]/g, (full, inner) => {
      const parsed = parseChordToken(inner);
      if (!parsed.playable) return full;
      const nextBase = transposeChord(parsed.base, semitones, useFlats);
      return `[${nextBase}${parsed.suffixChar}]`;
    });
  }).join('\n');
}

export function getChordsWithDegreesForKey(key = 'G', options = {}) {
  const { includeDiminished = false } = options;
  let cleanKey = String(key || 'G').trim();
  if (cleanKey === 'Abm') cleanKey = 'G#m';

  const parts = parseKeyParts(cleanKey) || { root: 'G', isMinor: false };
  const rootIdx = NOTE_INDEX[parts.root];
  if (rootIdx === undefined) {
    const fallback = [
      { chord: 'G', degree: 'I' },
      { chord: 'Am', degree: 'ii' },
      { chord: 'Bm', degree: 'iii' },
      { chord: 'C', degree: 'IV' },
      { chord: 'D', degree: 'V' },
      { chord: 'Em', degree: 'vi' },
      { chord: 'F#dim', degree: 'vii°' },
      { chord: 'D7', degree: 'V7' }
    ];
    return includeDiminished ? fallback : fallback.filter(item => item.degree !== 'vii°');
  }

  const fullKey = parts.root + (parts.isMinor ? 'm' : '');
  const useFlats = parts.isMinor
    ? FLAT_MINOR_KEYS.has(fullKey) || parts.root.includes('b')
    : FLAT_MAJOR_KEYS.has(fullKey) || parts.root.includes('b');
  const scale = useFlats ? NOTES_FLAT : NOTES_SHARP;
  const n = offset => scale[(rootIdx + offset) % 12];

  if (parts.isMinor) {
    const minorList = [
      { chord: `${n(0)}m`, degree: 'i' },
      { chord: `${n(2)}dim`, degree: 'ii°' },
      { chord: n(3), degree: 'III' },
      { chord: `${n(5)}m`, degree: 'iv' },
      { chord: `${n(7)}m`, degree: 'v' },
      { chord: n(8), degree: 'VI' },
      { chord: n(10), degree: 'VII' },
      { chord: `${n(7)}7`, degree: 'V7' }
    ];
    return includeDiminished ? minorList : minorList.filter(item => item.degree !== 'ii°');
  }

  const majorList = [
    { chord: n(0), degree: 'I' },
    { chord: `${n(2)}m`, degree: 'ii' },
    { chord: `${n(4)}m`, degree: 'iii' },
    { chord: n(5), degree: 'IV' },
    { chord: n(7), degree: 'V' },
    { chord: `${n(9)}m`, degree: 'vi' },
    { chord: `${n(11)}dim`, degree: 'vii°' },
    { chord: `${n(7)}7`, degree: 'V7' }
  ];
  return includeDiminished ? majorList : majorList.filter(item => item.degree !== 'vii°');
}

export function getChordsForKey(key = 'G', options = {}) {
  return getChordsWithDegreesForKey(key, options).map(item => item.chord);
}

export function classifyDirective(line) {
  const trimmed = cleanInvisibleBarChars(line).trim();
  if (!trimmed || !/^\{[^{}]+\}$/.test(trimmed)) return null;

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return null;

  if (/^(?:sot|start_of_tab|tab)$/i.test(inner)) {
    return { type: 'tab_start', label: 'Guitar Tab' };
  }
  if (/^(?:eot|end_of_tab|\/tab)$/i.test(inner)) {
    return { type: 'tab_end', label: '' };
  }

  const commentMatch = inner.match(/^(?:c|ci|comment|comment_italic)\s*:\s*(.+)$/i);
  if (commentMatch) {
    return { type: 'comment', label: commentMatch[1].trim() };
  }

  if (/^(?:eoc|end_of_chorus|eov|end_of_verse|eob|end_of_bridge|eoi|end_of_intro)$/i.test(inner)) {
    return { type: 'section_end', label: '' };
  }

  const startMap = [
    [/^(?:soc|start_of_chorus)(?:\s*:\s*(.+))?$/i, 'Chorus'],
    [/^(?:sov|start_of_verse)(?:\s*:\s*(.+))?$/i, 'Verse'],
    [/^(?:sob|start_of_bridge)(?:\s*:\s*(.+))?$/i, 'Bridge'],
    [/^(?:soi|start_of_intro)(?:\s*:\s*(.+))?$/i, 'Intro']
  ];
  for (const [re, fallback] of startMap) {
    const m = inner.match(re);
    if (m) return { type: 'section', label: (m[1] || fallback).trim() };
  }

  if (!inner.includes(':')) {
    return { type: 'section', label: inner };
  }

  return { type: 'other', label: trimmed };
}

export function isTabLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.includes('[')) return false;
  const m = trimmed.match(/^[A-Ga-g][#b]?\s*[\|:]([-0-9hHpPbBrRsS\/\\~^xX*()|.\s]+)$/);
  if (!m) return false;
  const body = m[1];
  const dashCount = (body.match(/-/g) || []).length;
  return dashCount >= 3;
}

export function isBarProgressionLine(line) {
  const trimmed = cleanInvisibleBarChars(line).trim();
  if (!trimmed || !trimmed.includes('|') || !trimmed.includes('[')) return false;
  if (isTabLine(trimmed)) return false;

  const withoutComments = trimmed.replace(INLINE_COMMENT_RE, ' ');

  let hasValidChordToken = false;
  const tokenRe = /\[([^\]]+)\]/g;
  let m;
  while ((m = tokenRe.exec(withoutComments)) !== null) {
    const parsed = parseChordToken(m[1]);
    if (parsed.playable || parsed.art === 'nc') {
      hasValidChordToken = true;
      break;
    }
  }
  if (!hasValidChordToken) return false;

  const withoutChords = withoutComments.replace(/\[[^\]]+\]/g, ' ');
  const withoutRepeats = withoutChords.replace(/(?:\(\s*)?(?:[xX×]\s*\d+|\d+\s*[xX×])(?:\s*\))?/g, ' ');
  return /^[\s|/:%\-–—•·.,]+$/.test(withoutRepeats);
}

function renderChordLabelHtml(rawToken, semitones, useFlats, chordsSet) {
  const parsed = parseChordToken(rawToken);
  if (!parsed.base) return '';

  if (parsed.art === 'nc') {
    return '<span class="chord-label chord-nc" title="No Chord / Stop">N.C.</span>';
  }

  const displayBase = parsed.playable
    ? transposeChord(parsed.base, semitones, useFlats)
    : parsed.base;

  if (parsed.playable && chordsSet) {
    chordsSet.add(displayBase);
  }

  let artHtml = '';
  let titleAttr = '';
  if (parsed.art === 'strum') {
    artHtml = '<span class="chord-art art-strum" aria-label="single strum">↓</span>';
    titleAttr = ' title="Single strum (let ring)"';
  } else if (parsed.art === 'mute') {
    artHtml = '<span class="chord-art art-mute" aria-label="strum and mute">↓✕</span>';
    titleAttr = ' title="Strum & mute (stop)"';
  }

  const dataAttr = parsed.playable
    ? ` role="button" tabindex="0" data-chord="${escapeHtml(displayBase)}"`
    : '';

  return `<span class="chord-label"${dataAttr}${titleAttr}>${escapeHtml(displayBase)}${artHtml}</span>`;
}

function splitBarMeasures(working) {
  const delimRe = /:\|:|\|:|:\||\|\||\|/g;
  const pieces = [];
  let lastIdx = 0;
  let prevDelim = '|';
  let m;

  while ((m = delimRe.exec(working)) !== null) {
    const content = working.slice(lastIdx, m.index).trim();
    const delim = m[0];

    if (content) {
      const rightDelim = delim === ':|:' ? ':|' : delim;
      pieces.push({ content, leftDelim: prevDelim, rightDelim });
      prevDelim = delim === ':|:' ? '|:' : delim;
    } else if (delim === '|:' || delim === ':|:' || delim === '||') {
      prevDelim = delim === ':|:' ? '|:' : delim;
    }

    lastIdx = delimRe.lastIndex;
  }

  const tail = working.slice(lastIdx).trim();
  if (tail) {
    pieces.push({ content: tail, leftDelim: prevDelim, rightDelim: '|' });
  }

  return pieces;
}

function renderBarProgressionLineHtml(line, semitones, useFlats, chordsSet, barState = null) {
  const inlineNotes = [];
  let working = cleanInvisibleBarChars(line)
    .replace(INLINE_COMMENT_RE, (_, noteText) => {
      const cleanNote = String(noteText || '').trim();
      if (cleanNote) inlineNotes.push(cleanNote);
      return ' ';
    })
    .trim();

  let explicitRepeat = 0;

  const repeatMatch = working.match(/(?:\s*\(?\s*(?:[xX×]\s*(\d+)|(\d+)\s*[xX×])\s*\)?)\s*$/);
  if (repeatMatch) {
    explicitRepeat = Math.max(1, Math.min(16, Number(repeatMatch[1] || repeatMatch[2]) || 1));
    working = working.slice(0, repeatMatch.index).trim();
  }

  const rawPieces = splitBarMeasures(working);
  if (!rawPieces.length) return '';

  const hasRepeatBarline = rawPieces.some(p => p.leftDelim === '|:' || p.rightDelim === ':|');
  const barCells = [];
  let lastBarChord = barState ? barState.lastBarChord : '';

  for (let idx = 0; idx < rawPieces.length; idx++) {
    const piece = rawPieces[idx];
    const prevPiece = idx > 0 ? rawPieces[idx - 1] : null;

    const tokens = [];
    // Dots (.) and middle dots (·) act as half-bar visual separators; only '/' denotes a beat hold
    const tokenRe = /\[([^\]]+)\]|(%)|(\/)/g;
    let m;
    let chordCount = 0;
    let hasBeatHold = false;
    let barFirstPlayable = '';

    while ((m = tokenRe.exec(piece.content)) !== null) {
      if (m[1] !== undefined) {
        const parsed = parseChordToken(m[1]);
        const chordHtml = renderChordLabelHtml(m[1], semitones, useFlats, chordsSet);
        if (chordHtml) {
          tokens.push({ type: 'chord', html: chordHtml });
          chordCount++;
          if (parsed.playable && !barFirstPlayable) {
            barFirstPlayable = transposeChord(parsed.base, semitones, useFlats);
          }
        }
      } else if (m[2] === '%') {
        const chordAttr = lastBarChord
          ? ` role="button" tabindex="0" data-chord="${escapeHtml(lastBarChord)}" title="Repeat previous bar (${escapeHtml(lastBarChord)})"`
          : ' title="Repeat previous bar"';
        tokens.push({ type: 'same', html: `<span class="bar-same"${chordAttr}>%</span>` });
      } else if (m[3] === '/') {
        hasBeatHold = true;
        tokens.push({ type: 'beat', html: '<span class="bar-beat" title="Beat hold (1 beat)" aria-label="hold beat">/</span>' });
      }
    }

    if (!tokens.length) continue;

    if (barFirstPlayable) {
      lastBarChord = barFirstPlayable;
    }

    let innerHtml;
    let barClass;

    if (tokens.length === 1) {
      innerHtml = tokens[0].html;
      barClass = 'full-bar';
    } else if (tokens.length === 2 && chordCount === 2 && !hasBeatHold) {
      innerHtml = `${tokens[0].html}<span class="bar-half-dot" aria-hidden="true">·</span>${tokens[1].html}`;
      barClass = 'half-bar';
    } else if (tokens.length === 4) {
      innerHtml = `${tokens[0].html}${tokens[1].html}<span class="bar-mid-sep" aria-hidden="true"></span>${tokens[2].html}${tokens[3].html}`;
      barClass = 'quarter-bar';
    } else {
      innerHtml = tokens.map(t => t.html).join('');
      barClass = tokens.length === 2 ? 'half-bar' : 'multi-bar';
    }

    const classes = ['bar-cell', barClass];
    if (piece.leftDelim === '|:') {
      classes.push('rep-start');
      if (prevPiece) classes.push('after-special');
    } else if (piece.leftDelim === '||' && !prevPiece) {
      classes.push('dbl-start');
    } else if (prevPiece && prevPiece.rightDelim === '||') {
      classes.push('no-left-bar');
    } else if (prevPiece && prevPiece.rightDelim === ':|') {
      classes.push('after-special');
    }

    if (piece.rightDelim === ':|') {
      classes.push('rep-end');
    } else if (piece.rightDelim === '||') {
      classes.push('dbl-end');
    }

    const leftMark = piece.leftDelim === '|:' ? '<span class="bar-rep-dots left" aria-hidden="true"></span>' : '';
    const rightMark = piece.rightDelim === ':|' ? '<span class="bar-rep-dots right" aria-hidden="true"></span>' : '';

    barCells.push(`<span class="${classes.join(' ')}">${leftMark}${innerHtml}${rightMark}</span>`);
  }

  if (barState) {
    barState.lastBarChord = lastBarChord;
  }

  if (!barCells.length) return '';

  // Universal: |: ... :| implies 2 passes automatically; show badge for 3x+ or legacy non-repeat-barline x2
  const repeatCount = explicitRepeat > 1 ? explicitRepeat : (hasRepeatBarline ? 2 : 1);
  const showRepeatBadge = explicitRepeat > 2 || (explicitRepeat === 2 && !hasRepeatBarline);
  const repeatAttr = repeatCount > 1 ? ` data-bar-repeat="${repeatCount}"` : '';
  const repeatHtml = showRepeatBadge
    ? `<span class="bar-repeat" aria-label="Repeat ${repeatCount} times">×${repeatCount}</span>`
    : '';
  const notesHtml = inlineNotes
    .map(note => `<span class="bar-note">${escapeHtml(note)}</span>`)
    .join('');

  return `<div class="song-line bar-line"${repeatAttr}><span class="bar-group">${barCells.join('')}</span>${repeatHtml}${notesHtml}</div>`;
}

function parseLyricChordLine(line) {
  const items = [];
  const re = /\[([^\]]+)\]|(:\|:|\|:|:\||\|\||\|)|\{\s*(?:c|ci|comment|comment_italic)\s*:\s*([^{}]*?\S[^{}]*?)\s*\}/gi;
  let lastIdx = 0;
  let match;

  const appendText = text => {
    if (!text) return;
    const last = items[items.length - 1];
    if (!last || last.type === 'bar' || last.type === 'note') {
      items.push({ type: 'segment', chord: '', text });
    } else {
      last.text += text;
    }
  };

  while ((match = re.exec(line)) !== null) {
    if (match.index > lastIdx) {
      appendText(line.slice(lastIdx, match.index));
    }

    if (match[1] !== undefined) {
      items.push({ type: 'segment', chord: match[1].trim(), text: '' });
    } else if (match[2] !== undefined) {
      items.push({ type: 'bar', delim: match[2] });
    } else if (match[3] !== undefined) {
      items.push({ type: 'note', text: match[3].trim() });
    }
    lastIdx = re.lastIndex;
  }

  if (lastIdx < line.length) {
    appendText(line.slice(lastIdx));
  }

  const cleaned = [];
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    if (cur.type === 'bar' || cur.type === 'note') {
      cleaned.push(cur);
      continue;
    }
    const prevIsBar = items[i - 1]?.type === 'bar';
    const nextIsBar = items[i + 1]?.type === 'bar';
    const prevIsNote = items[i - 1]?.type === 'note';
    const nextIsNote = items[i + 1]?.type === 'note';

    let text = cur.text;
    if (prevIsBar) text = text.replace(/^\s+/, '');
    if (nextIsBar) text = text.replace(/\s+$/, '');

    if (!cur.chord && !text.trim() && (prevIsBar || nextIsBar || prevIsNote || nextIsNote)) {
      continue;
    }
    cleaned.push({ type: 'segment', chord: cur.chord, text });
  }

  return cleaned;
}

// Keep Latin/English words unbroken when a chord lands mid-word (e.g. forgive[C]ness)
function groupMidWordChordSegments(items) {
  const expanded = items.map(it => ({ ...it }));
  let i = 0;

  while (i < expanded.length - 1) {
    const cur = expanded[i];
    const next = expanded[i + 1];

    if (
      cur.type === 'segment' &&
      next.type === 'segment' &&
      /[A-Za-z0-9'’-]$/.test(cur.text) &&
      /^[A-Za-z0-9'’-]/.test(next.text)
    ) {
      const lastWs = cur.text.match(/^([\s\S]*\s+)([A-Za-z0-9'’-]+)$/);
      if (lastWs) {
        expanded.splice(
          i,
          1,
          { type: 'segment', chord: cur.chord, text: lastWs[1] },
          { type: 'segment', chord: '', text: lastWs[2], joinRight: true }
        );
        i++;
      } else {
        cur.joinRight = true;
      }

      const nextItem = expanded[i + 1];
      const firstWs = nextItem.text.match(/^([A-Za-z0-9'’-]+[^\s]*)(\s+[\s\S]*)$/);
      if (firstWs) {
        expanded.splice(
          i + 1,
          1,
          { type: 'segment', chord: nextItem.chord, text: firstWs[1] },
          { type: 'segment', chord: '', text: firstWs[2] }
        );
      }
    }
    i++;
  }

  const grouped = [];
  let idx = 0;
  while (idx < expanded.length) {
    const cur = expanded[idx];
    if (cur.type === 'segment' && cur.joinRight) {
      const parts = [cur];
      let totalLen = cur.text.length;
      while (
        parts[parts.length - 1].joinRight &&
        idx + 1 < expanded.length &&
        expanded[idx + 1].type === 'segment' &&
        parts.length < 4 &&
        totalLen + expanded[idx + 1].text.length <= 32
      ) {
        idx++;
        parts.push(expanded[idx]);
        totalLen += expanded[idx].text.length;
      }
      grouped.push({ type: 'word', parts });
    } else {
      grouped.push(cur);
    }
    idx++;
  }

  return grouped;
}

function renderInlineBarHtml(delim = '|') {
  if (delim === '||') {
    return '<span class="inline-bar-sep inline-bar-double" aria-hidden="true"></span>';
  }
  if (delim === '|:') {
    return '<span class="inline-bar-sep inline-bar-rep-start" aria-hidden="true"><span class="bar-rep-dots left"></span></span>';
  }
  if (delim === ':|') {
    return '<span class="inline-bar-sep inline-bar-rep-end" aria-hidden="true"><span class="bar-rep-dots right"></span></span>';
  }
  if (delim === ':|:') {
    return '<span class="inline-bar-sep inline-bar-rep-end" aria-hidden="true"><span class="bar-rep-dots right"></span></span><span class="inline-bar-sep inline-bar-rep-start" aria-hidden="true"><span class="bar-rep-dots left"></span></span>';
  }
  return '<span class="inline-bar-sep" aria-hidden="true"></span>';
}

export function renderSongHtml(content, semitones = 0, useFlats = false) {
  const rawLines = String(content || '').replace(/\r\n?/g, '\n').split('\n');
  const chordsSet = new Set();
  const out = [];
  const barState = { lastBarChord: '' };

  let inTabBlock = false;
  let tabBuffer = [];

  const flushTabBuffer = () => {
    if (!tabBuffer.length) return;
    out.push(`<pre class="tab-block">${escapeHtml(tabBuffer.join('\n'))}</pre>`);
    tabBuffer = [];
  };

  const renderSegmentHtml = seg => {
    const chordHtml = seg.chord
      ? renderChordLabelHtml(seg.chord, semitones, useFlats, chordsSet)
      : '<span class="chord-label empty-chord" aria-hidden="true">&nbsp;</span>';
    const lyricHtml = `<span class="lyric-text">${escapeHtml(seg.text || ' ')}</span>`;
    return `<span class="chord-segment">${chordHtml}${lyricHtml}</span>`;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();

    const directive = classifyDirective(trimmed);

    if (inTabBlock) {
      if (directive?.type === 'tab_end') {
        inTabBlock = false;
        flushTabBuffer();
      } else {
        tabBuffer.push(line);
      }
      continue;
    }

    if (directive?.type === 'tab_start') {
      flushTabBuffer();
      barState.lastBarChord = '';
      inTabBlock = true;
      continue;
    }

    if (isTabLine(line)) {
      barState.lastBarChord = '';
      tabBuffer.push(line);
      continue;
    } else if (tabBuffer.length) {
      flushTabBuffer();
    }

    if (!trimmed) {
      barState.lastBarChord = '';
      out.push('<div class="empty-line"></div>');
      continue;
    }

    if (directive) {
      if (directive.type === 'comment') {
        out.push(`<div class="comment-line">${escapeHtml(directive.label)}</div>`);
      } else if (directive.type === 'section') {
        barState.lastBarChord = '';
        out.push(`<div class="section-heading">${escapeHtml(directive.label)}</div>`);
      }
      continue;
    }

    if (isBarProgressionLine(line)) {
      const barHtml = renderBarProgressionLineHtml(line, semitones, useFlats, chordsSet, barState);
      if (barHtml) {
        out.push(barHtml);
        continue;
      }
    }

    barState.lastBarChord = '';
    const items = parseLyricChordLine(line);
    const hasChords = items.some(it => it.type === 'segment' && Boolean(it.chord));
    const hasBars = items.some(it => it.type === 'bar');
    const hasNotes = items.some(it => it.type === 'note');
    const hasLyrics = items.some(it => it.type === 'segment' && Boolean(it.text.trim()));

    if (hasChords && !hasLyrics && !hasBars && !hasNotes) {
      const chordEls = items
        .filter(it => it.type === 'segment' && it.chord)
        .map(it => renderChordLabelHtml(it.chord, semitones, useFlats, chordsSet))
        .join('');
      out.push(`<div class="song-line chord-only">${chordEls}</div>`);
      continue;
    }

    if (!hasChords && !hasBars && !hasNotes) {
      out.push(`<div class="song-line"><span class="lyric-text">${escapeHtml(line)}</span></div>`);
      continue;
    }

    const groupedItems = groupMidWordChordSegments(items);
    const lineHtml = groupedItems.map(it => {
      if (it.type === 'bar') {
        return renderInlineBarHtml(it.delim);
      }
      if (it.type === 'note') {
        return `<span class="inline-note">${escapeHtml(it.text)}</span>`;
      }
      if (it.type === 'word') {
        return `<span class="chord-word">${it.parts.map(renderSegmentHtml).join('')}</span>`;
      }
      return renderSegmentHtml(it);
    }).join('');

    out.push(`<div class="song-line${hasBars ? ' has-inline-bars' : ''}">${lineHtml}</div>`);
  }

  flushTabBuffer();

  return {
    html: out.join(''),
    chords: Array.from(chordsSet)
  };
}

// ============================================================
// VISUAL STRUMMING PATTERN PARSER, RENDERER & PRACTICE HELPERS
// ============================================================
export function resolveStrumGrid(grid = 'auto', timeSig = '4/4') {
  if (grid && grid !== 'auto') return grid;
  if (timeSig === '3/4') return '3/4';
  if (timeSig === '6/8') return '6/8';
  return 'auto';
}

function normalizeStrumRaw(patternStr) {
  return String(patternStr || '')
    .trim()
    .replace(/↓/g, 'D')
    .replace(/↑/g, 'U')
    .replace(/[✕×]/g, 'X');
}

function isDescriptiveStrumNote(normalized) {
  if (!normalized) return false;
  const hasNonStrumWord = /[A-CE-TVWYZ]{3,}/i.test(normalized);
  const hasAnyValidChar = /[DUXdux\-._·|]/.test(normalized);
  return hasNonStrumWord || !hasAnyValidChar;
}

function parseStrumTokens(patternStr) {
  const normalized = normalizeStrumRaw(patternStr);
  if (!normalized) return { note: '', steps: [], hasManualBar: false };
  if (isDescriptiveStrumNote(normalized)) {
    return { note: String(patternStr || '').trim(), steps: [], hasManualBar: false };
  }

  const hasExplicitRest = /[-._·]/.test(normalized);
  let source = normalized;
  if (!hasExplicitRest && /\s/.test(normalized)) {
    const groups = normalized.split(/\s+/).filter(Boolean);
    const hasMultiStrokeGroup = groups.some(g => g.replace(/\|/g, '').length >= 2);
    if (hasMultiStrokeGroup) {
      source = groups.join('-');
    }
  }

  const steps = [];
  let pendingBar = false;
  let hasManualBar = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '|') {
      if (steps.length > 0) {
        pendingBar = true;
        hasManualBar = true;
      }
    } else if (ch === 'D' || ch === 'd') {
      steps.push({ code: 'D', type: 'down', barStart: pendingBar });
      pendingBar = false;
    } else if (ch === 'U' || ch === 'u') {
      steps.push({ code: 'U', type: 'up', barStart: pendingBar });
      pendingBar = false;
    } else if (ch === 'X' || ch === 'x') {
      steps.push({ code: 'X', type: 'mute', barStart: pendingBar });
      pendingBar = false;
    } else if (ch === '-' || ch === '.' || ch === '_' || ch === '·') {
      steps.push({ code: '-', type: 'rest', barStart: pendingBar });
      pendingBar = false;
    }
  }

  return { note: '', steps, hasManualBar };
}

export function getStrumSlotCount(grid = 'auto', isHalfBar = false, timeSig = '4/4') {
  const resolved = resolveStrumGrid(grid, timeSig);
  if (resolved === '16th') return isHalfBar ? 8 : 16;
  if (resolved === '3/4' || resolved === '6/8') return isHalfBar ? 3 : 6;
  if (resolved === 'auto' && timeSig === '2/4') return isHalfBar ? 2 : 4;
  return isHalfBar ? 4 : 8;
}

export function parseStrumSteps(patternStr, grid = 'auto', isHalfBar = false, timeSig = '4/4') {
  const resolved = resolveStrumGrid(grid, timeSig);
  const parsed = parseStrumTokens(patternStr);
  if (parsed.note) return null;

  let targetLen = getStrumSlotCount(resolved, isHalfBar, timeSig);
  if (resolved === 'auto') {
    if (parsed.steps.length > targetLen) {
      targetLen = isHalfBar ? 8 : (timeSig === '2/4' ? 8 : 16);
    }
    targetLen = Math.max(targetLen, parsed.steps.length);
  }

  const codes = Array(targetLen).fill('-');
  const copyLen = Math.min(targetLen, parsed.steps.length);
  for (let i = 0; i < copyLen; i++) {
    codes[i] = parsed.steps[i].code;
  }
  return codes;
}

export function serializeStrumSteps(codes, grid = 'auto', barStarts = null, timeSig = '4/4') {
  if (!Array.isArray(codes) || !codes.length) return '';
  if (!codes.some(c => c === 'D' || c === 'U' || c === 'X')) return '';

  const resolved = resolveStrumGrid(grid, timeSig);
  const effective16th = resolved === '16th' || (resolved === 'auto' && codes.length >= 13);
  const groupSize = effective16th ? 4 : (resolved === '6/8' ? 3 : 2);
  const barSet = barStarts instanceof Set ? barStarts : new Set();

  let out = '';
  for (let i = 0; i < codes.length; i++) {
    if (i > 0) {
      if (barSet.has(i)) out += ' | ';
      else if (i % groupSize === 0) out += ' ';
    }
    out += codes[i];
  }
  return out;
}

export function cycleStrumSlot(patternStr, slotIdx, grid = 'auto', isHalfBar = false, timeSig = '4/4') {
  const parsed = parseStrumTokens(patternStr);
  if (parsed.note) return null;

  const codes = parseStrumSteps(patternStr, grid, isHalfBar, timeSig);
  if (!codes || slotIdx < 0 || slotIdx >= codes.length) return null;

  const barStarts = new Set();
  parsed.steps.forEach((step, idx) => {
    if (step.barStart && idx > 0 && idx < codes.length) barStarts.add(idx);
  });

  const nextStroke = { '-': 'D', 'D': 'U', 'U': 'X', 'X': '-' };
  codes[slotIdx] = nextStroke[codes[slotIdx]] || 'D';
  return serializeStrumSteps(codes, grid, barStarts, timeSig);
}

export function remapStrumSteps(patternStr, fromGrid = 'auto', toGrid = 'auto', isHalfBar = false, timeSig = '4/4') {
  const raw = String(patternStr || '').trim();
  if (!raw) return '';

  const parsed = parseStrumTokens(raw);
  if (parsed.note || !parsed.steps.length) return raw;

  const oldCodes = parsed.steps.map(s => s.code);
  const oldBars = new Set();
  parsed.steps.forEach((s, i) => {
    if (s.barStart && i > 0) oldBars.add(i);
  });

  const resolvedTo = resolveStrumGrid(toGrid, timeSig);
  const oldLen = oldCodes.length;
  const targetLen = resolvedTo === 'auto'
    ? (oldLen > (isHalfBar ? 4 : 8) ? (isHalfBar ? 8 : 16) : getStrumSlotCount('auto', isHalfBar, timeSig))
    : getStrumSlotCount(resolvedTo, isHalfBar, timeSig);

  if (oldLen === targetLen) {
    return serializeStrumSteps(oldCodes, resolvedTo, oldBars, timeSig);
  }

  const nextCodes = Array(targetLen).fill('-');
  const nextBars = new Set();

  if (targetLen === oldLen * 2) {
    for (let i = 0; i < oldLen; i++) {
      nextCodes[i * 2] = oldCodes[i];
      if (oldBars.has(i)) nextBars.add(i * 2);
    }
    return serializeStrumSteps(nextCodes, resolvedTo, nextBars, timeSig);
  }

  if (oldLen === targetLen * 2) {
    for (let i = 0; i < targetLen; i++) {
      const a = oldCodes[i * 2];
      const b = oldCodes[i * 2 + 1];
      nextCodes[i] = a !== '-' ? a : b;
      if (oldBars.has(i * 2) || oldBars.has(i * 2 + 1)) nextBars.add(i);
    }
    return serializeStrumSteps(nextCodes, resolvedTo, nextBars, timeSig);
  }

  const copyLen = Math.min(oldLen, targetLen);
  for (let i = 0; i < copyLen; i++) {
    nextCodes[i] = oldCodes[i];
    if (oldBars.has(i)) nextBars.add(i);
  }
  return serializeStrumSteps(nextCodes, resolvedTo, nextBars, timeSig);
}

function getStrumBeatLabels(count, grid = 'auto', isHalfBar = false, timeSig = '4/4') {
  const resolved = resolveStrumGrid(grid, timeSig);
  const cycle = (pattern, n) => Array.from({ length: n }, (_, i) => pattern[i % pattern.length]);

  if (resolved === '16th') {
    const seq = isHalfBar
      ? ['1', 'e', '&', 'a', '2', 'e', '&', 'a']
      : ['1', 'e', '&', 'a', '2', 'e', '&', 'a', '3', 'e', '&', 'a', '4', 'e', '&', 'a'];
    return cycle(seq, count);
  }
  if (resolved === '8th') {
    const seq = isHalfBar
      ? ['1', '&', '2', '&']
      : ['1', '&', '2', '&', '3', '&', '4', '&'];
    return cycle(seq, count);
  }
  if (resolved === '3/4') {
    return cycle(['1', '&', '2', '&', '3', '&'], count);
  }
  if (resolved === '6/8') {
    return cycle(['1', '2', '3', '4', '5', '6'], count);
  }

  if (timeSig === '2/4' && !isHalfBar) {
    if (count === 4) return ['1', '&', '2', '&'];
    if (count === 8) return ['1', 'e', '&', 'a', '2', 'e', '&', 'a'];
  }

  if (isHalfBar) {
    if (count > 4 && count <= 8) {
      return cycle(['1', 'e', '&', 'a', '2', 'e', '&', 'a'], count);
    }
    return cycle(['1', '&', '2', '&'], count);
  }

  if (count === 4) return ['1', '2', '3', '4'];
  if (count === 6) return ['1', '&', '2', '&', '3', '&'];
  if (count === 8) return ['1', '&', '2', '&', '3', '&', '4', '&'];
  if (count === 12) return ['1', '&', 'a', '2', '&', 'a', '3', '&', 'a', '4', '&', 'a'];
  if (count >= 13 && count <= 16) {
    return cycle(['1', 'e', '&', 'a', '2', 'e', '&', 'a', '3', 'e', '&', 'a', '4', 'e', '&', 'a'], count);
  }

  return cycle(['1', '&', '2', '&', '3', '&', '4', '&'], count);
}

function buildStrumTimelineHtml(steps, {
  grid = 'auto',
  timeSig = '4/4',
  isHalfBar = false,
  hasManualBar = false,
  interactive = false,
  target = 'main',
  widthPct = 100,
  ariaLabel = 'Strumming pattern'
} = {}) {
  const count = steps.length;
  if (!count) return '';

  const resolved = resolveStrumGrid(grid, timeSig);
  const effectiveGrid = resolved === 'auto' && ((isHalfBar && count > 4 && count <= 8) || (!isHalfBar && count >= 13 && count <= 16))
    ? '16th'
    : resolved;
  const is16th = effectiveGrid === '16th';
  const labels = getStrumBeatLabels(count, resolved, isHalfBar, timeSig);

  let halfBarSplitIdx = -1;
  if (!isHalfBar && !hasManualBar && resolved !== '3/4' && resolved !== '6/8') {
    if (is16th && count === 16) halfBarSplitIdx = 8;
    else if (!is16th && count === 8) halfBarSplitIdx = 4;
  }

  const beatGroupSize = is16th ? 4 : (resolved === '6/8' ? 3 : 2);

  const cellsHtml = steps.map((step, idx) => {
    const label = labels[idx] || '';
    const isMainBeat = /^\d+$/.test(label);
    const beatCls = isMainBeat ? 'strum-beat main-beat' : 'strum-beat';
    const isAltBeat = Math.floor(idx / beatGroupSize) % 2 === 1;

    const classes = ['strum-slot', step.type];
    if (is16th) classes.push('is-16th');
    if (isAltBeat) classes.push('alt-beat');
    if (step.barStart) {
      classes.push('bar-start');
    } else if (idx === halfBarSplitIdx) {
      classes.push('half-start');
    } else if (!hasManualBar && idx > 0 && idx % beatGroupSize === 0) {
      classes.push('beat-start');
    }

    const svg = STRUM_SVG[step.type] || STRUM_SVG.rest;
    const inner = `<span class="strum-icon">${svg}</span><span class="${beatCls}">${label}</span>`;

    if (interactive) {
      classes.push('is-interactive');
      return `<button type="button" class="${classes.join(' ')}" data-strum-idx="${idx}" data-strum-slot="${idx}" data-strum-target="${target}" title="Tap beat ${label || idx + 1} to cycle stroke">${inner}</button>`;
    }

    const titles = { down: 'Down strum', up: 'Up strum', mute: 'Mute / Chuck', rest: 'Rest / Hold' };
    return `<span class="${classes.join(' ')}" data-strum-idx="${idx}" title="${titles[step.type] || ''}">${inner}</span>`;
  }).join('');

  const timelineClasses = ['strum-timeline'];
  if (is16th) timelineClasses.push('is-16th');
  if (isHalfBar && widthPct < 100) timelineClasses.push('is-proportional');

  const styleAttr = `--strum-cols:${count};${widthPct < 100 ? `width:${widthPct}%;` : ''}`;
  return `<div class="${timelineClasses.join(' ')}" style="${styleAttr}" aria-label="${escapeHtml(ariaLabel)}">${cellsHtml}</div>`;
}

export function renderStrummingHtml(patternStr, grid = 'auto', options = {}) {
  const { isHalfBar = false, widthPct = 100, timeSig = '4/4' } = options;
  const parsed = parseStrumTokens(patternStr);
  if (parsed.note) {
    return `<div class="strum-note-wrap"><span class="strum-text-note">${escapeHtml(parsed.note)}</span></div>`;
  }
  if (!parsed.steps.length) return '';

  return buildStrumTimelineHtml(parsed.steps, {
    grid,
    timeSig,
    isHalfBar,
    hasManualBar: parsed.hasManualBar,
    interactive: false,
    widthPct,
    ariaLabel: `Strumming pattern ${patternStr}`
  });
}

export function renderStrummingStripHtml(mainPattern, halfPattern = '', grid = 'auto', timeSig = '4/4') {
  const main = String(mainPattern || '').trim();
  const half = String(halfPattern || '').trim();
  if (!main && !half) return '';

  const mainParsed = main ? parseStrumTokens(main) : null;
  const halfParsed = half ? parseStrumTokens(half) : null;

  let halfWidthPct = 100;
  if (mainParsed && mainParsed.steps.length > 0 && halfParsed && halfParsed.steps.length > 0) {
    if (halfParsed.steps.length < mainParsed.steps.length) {
      halfWidthPct = Math.max(45, Math.min(100, Math.round((halfParsed.steps.length / mainParsed.steps.length) * 10000) / 100));
    }
  }

  const sections = [];
  if (main) {
    const caption = half ? '<div class="strum-block-label">Full Bar</div>' : '';
    sections.push(`<div class="strum-block">${caption}${renderStrummingHtml(main, grid, { isHalfBar: false, widthPct: 100, timeSig })}</div>`);
  }
  if (half) {
    sections.push(`<div class="strum-block half-block"><div class="strum-block-label">Half Bar</div>${renderStrummingHtml(half, grid, { isHalfBar: true, widthPct: halfWidthPct, timeSig })}</div>`);
  }
  return sections.join('');
}

export function renderInteractiveStrumEditorHtml(mainPattern, halfPattern = '', grid = 'auto', timeSig = '4/4') {
  const mainTrim = String(mainPattern || '').trim();
  const halfTrim = String(halfPattern || '').trim();
  const mainParsed = parseStrumTokens(mainTrim);
  const halfParsed = parseStrumTokens(halfTrim);

  const mapCodesWithBars = (codes, parsed) => codes.map((code, idx) => ({
    code,
    type: code === 'D' ? 'down' : code === 'U' ? 'up' : code === 'X' ? 'mute' : 'rest',
    barStart: Boolean(parsed.steps[idx]?.barStart)
  }));

  const mainClearBtn = mainTrim
    ? '<button type="button" class="strum-row-clear" data-strum-clear="main">Clear</button>'
    : '';
  const halfClearBtn = halfTrim
    ? '<button type="button" class="strum-row-clear" data-strum-clear="half">Clear</button>'
    : '';

  const blocks = [];

  if (mainParsed.note) {
    blocks.push(`
      <div class="strum-block">
        <div class="strum-block-head">
          <span class="strum-block-label">Full Bar Note</span>
          ${mainClearBtn}
        </div>
        <div class="strum-note-wrap"><span class="strum-text-note">${escapeHtml(mainParsed.note)}</span></div>
      </div>
    `);
  } else {
    const mainCodes = parseStrumSteps(mainTrim, grid, false, timeSig) || Array(getStrumSlotCount(grid, false, timeSig)).fill('-');
    const mainSteps = mapCodesWithBars(mainCodes, mainParsed);
    blocks.push(`
      <div class="strum-block">
        <div class="strum-block-head">
          <span class="strum-block-label">Full Bar</span>
          <div class="strum-block-head-right">
            <span class="strum-tap-hint">Tap: · → ↓ → ↑ → ✕</span>
            ${mainClearBtn}
          </div>
        </div>
        ${buildStrumTimelineHtml(mainSteps, {
          grid,
          timeSig,
          isHalfBar: false,
          hasManualBar: mainParsed.hasManualBar,
          interactive: true,
          target: 'main',
          widthPct: 100,
          ariaLabel: 'Interactive full bar strumming grid'
        })}
      </div>
    `);
  }

  if (halfParsed.note) {
    blocks.push(`
      <div class="strum-block half-block">
        <div class="strum-block-head">
          <span class="strum-block-label">Half Bar Note</span>
          ${halfClearBtn}
        </div>
        <div class="strum-note-wrap"><span class="strum-text-note">${escapeHtml(halfParsed.note)}</span></div>
      </div>
    `);
  } else {
    const mainLen = mainParsed.note
      ? getStrumSlotCount(grid, false, timeSig)
      : (parseStrumSteps(mainTrim, grid, false, timeSig)?.length || getStrumSlotCount(grid, false, timeSig));
    const halfCodes = parseStrumSteps(halfTrim, grid, true, timeSig) || Array(getStrumSlotCount(grid, true, timeSig)).fill('-');
    const halfSteps = mapCodesWithBars(halfCodes, halfParsed);
    const halfWidthPct = halfSteps.length < mainLen
      ? Math.max(50, Math.min(100, Math.round((halfSteps.length / mainLen) * 10000) / 100))
      : 100;

    blocks.push(`
      <div class="strum-block half-block">
        <div class="strum-block-head">
          <span class="strum-block-label">Half Bar (Optional)</span>
          ${halfClearBtn}
        </div>
        ${buildStrumTimelineHtml(halfSteps, {
          grid,
          timeSig,
          isHalfBar: true,
          hasManualBar: halfParsed.hasManualBar,
          interactive: true,
          target: 'half',
          widthPct: halfWidthPct,
          ariaLabel: 'Interactive half bar strumming grid'
        })}
      </div>
    `);
  }

  return blocks.join('');
}

export function getStrumPlaybackInfo(patternStr, grid = '8th') {
  const safeGrid = ['8th', '16th', '3/4', '6/8'].includes(grid) ? grid : '8th';
  const codes = parseStrumSteps(patternStr, safeGrid, false) || Array(getStrumSlotCount(safeGrid, false)).fill('-');
  const steps = codes.map(code => ({
    code,
    type: code === 'D' ? 'down' : code === 'U' ? 'up' : code === 'X' ? 'mute' : 'rest',
    barStart: false
  }));
  // 6/8 uses 2 dotted-quarter beats per bar (3 eighth-note slots per beat)
  const slotsPerBeat = safeGrid === '16th' ? 4 : (safeGrid === '6/8' ? 3 : 2);
  const beatsPerBar = safeGrid === '3/4' ? 3 : (safeGrid === '6/8' ? 2 : 4);
  const labels = getStrumBeatLabels(steps.length, safeGrid, false);
  return {
    grid: safeGrid,
    codes,
    steps,
    labels,
    slotsPerBeat,
    beatsPerBar,
    totalSlots: steps.length
  };
}

export function renderPracticeStrumGridHtml(patternStr, grid = '8th') {
  const info = getStrumPlaybackInfo(patternStr, grid);
  return buildStrumTimelineHtml(info.steps, {
    grid: info.grid,
    isHalfBar: false,
    hasManualBar: false,
    interactive: true,
    target: 'practice',
    widthPct: 100,
    ariaLabel: `Interactive practice strumming grid (${info.grid})`
  });
}

// Supports both spaced chord lines and compact barlines like |G | Em| or |:G / Em D:|
const COMPACT_CHORD_TOKEN_RE = /(:\|:|\|:|:\||\|\||\|)|([^\s|:]+(?::(?!\|)[^\s|:]*)*)/g;

function isChordsOverLyricsLine(line) {
  const trimmed = cleanInvisibleBarChars(line).trim();
  if (!trimmed || trimmed.includes('[') || isTabLine(trimmed)) return false;
  if (/^\{.*\}$/.test(trimmed)) return false;

  const spaced = trimmed.replace(/:\|:|\|:|:\||\|\||\|/g, ' ').trim();
  if (!spaced) return false;

  const parts = spaced.split(/\s+/);
  let chordHits = 0;
  for (const p of parts) {
    if (/^[/:%\-–—().,]+$/.test(p) || /^(?:[xX×]\d+|\d+[xX×])$/.test(p)) continue;
    const parsed = parseChordToken(p);
    if (parsed.playable || parsed.art === 'nc') {
      chordHits++;
    } else {
      return false;
    }
  }
  return chordHits > 0;
}

export function convertChordsOverLyrics(raw) {
  const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inTab = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (inTab) {
      out.push(line);
      if (/^\{\s*(?:eot|end_of_tab|\/tab)\s*\}$/i.test(trimmed)) inTab = false;
      continue;
    }
    if (/^\{\s*(?:sot|start_of_tab|tab)\s*\}$/i.test(trimmed)) {
      inTab = true;
      out.push(line);
      continue;
    }
    if (isTabLine(line)) {
      out.push(line);
      continue;
    }

    if (isChordsOverLyricsLine(line)) {
      const next = lines[i + 1];
      const nextIsLyric = next !== undefined &&
        next.trim() !== '' &&
        !isChordsOverLyricsLine(next) &&
        !isTabLine(next) &&
        !/^\{.*\}$/.test(next.trim());

      if (nextIsLyric) {
        const chordLine = expandTabs(cleanInvisibleBarChars(line));
        const lyricLine = expandTabs(next);
        const placements = [];
        COMPACT_CHORD_TOKEN_RE.lastIndex = 0;
        let m;
        while ((m = COMPACT_CHORD_TOKEN_RE.exec(chordLine)) !== null) {
          if (!m[2]) continue;
          const parsed = parseChordToken(m[2]);
          if (parsed.playable || parsed.art === 'nc') {
            placements.push({ idx: m.index, chord: m[2] });
          }
        }

        let merged = lyricLine;
        for (let k = placements.length - 1; k >= 0; k--) {
          const { idx, chord } = placements[k];
          if (idx >= merged.length) {
            merged += ' '.repeat(idx - merged.length) + `[${chord}]`;
          } else {
            merged = merged.slice(0, idx) + `[${chord}]` + merged.slice(idx);
          }
        }
        out.push(merged);
        i++;
      } else {
        COMPACT_CHORD_TOKEN_RE.lastIndex = 0;
        const wrapped = cleanInvisibleBarChars(line).replace(COMPACT_CHORD_TOKEN_RE, (full, delim, tok) => {
          if (delim) return delim;
          const parsed = parseChordToken(tok);
          return parsed.playable || parsed.art === 'nc' ? `[${tok}]` : tok;
        });
        out.push(wrapped.trim());
      }
    } else {
      out.push(line);
    }
  }

  return out.join('\n');
}

export function extractPlainLyrics(content) {
  const lines = String(content || '').replace(/\r\n?/g, '\n').split('\n');
  const kept = [];
  let inTab = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (inTab) {
      if (/^\{\s*(?:eot|end_of_tab|\/tab)\s*\}$/i.test(trimmed)) inTab = false;
      continue;
    }
    if (/^\{\s*(?:sot|start_of_tab|tab)\s*\}$/i.test(trimmed)) {
      inTab = true;
      continue;
    }
    if (isTabLine(line) || isBarProgressionLine(line)) continue;
    if (/^\{.*\}$/.test(trimmed)) continue;

    const plain = line
      .replace(INLINE_COMMENT_RE, ' ')
      .replace(/\[[^\]]+\]/g, '')
      .replace(/:\|:|\|:|:\||\|\||\|/g, ' ')
      .trim();
    if (plain) kept.push(plain);
  }

  return kept.join(' ');
}