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

const FLAT_MAJOR_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);
const FLAT_MINOR_KEYS = new Set(['Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm']);

const CHORD_TOKEN_RE = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/;
const VALID_SUFFIX_RE = /^(?:$|M|maj|min|m|-|dim|aug|sus[24]?|sus2sus4|add\d+|5|6|6\/9|69|7|9|11|13|alt|°|o|ø|\+|maj7|maj9|maj11|maj13|M7|M9|Δ7?|m6|m6\/9|m7|m9|m11|m13|madd9|mmaj7|m\(maj7\)|mM7|min7|min9|dim7|aug7|m7b5|m7-5|7sus4|7sus2|7b5|7#5|7b9|7#9|7alt|9sus4|\d*(?:b5|#5|b9|#9|#11|b13|sus2|sus4|add9|add11|add2|add4|\(add9\)|\(maj7\))*)$/i;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  if (/^(?:N\.?C\.?|%|-+|x\d+)$/i.test(clean)) return false;
  const m = clean.match(CHORD_TOKEN_RE);
  if (!m) return false;
  if (NOTE_INDEX[m[1]] === undefined) return false;
  if (m[3] && NOTE_INDEX[m[3]] === undefined) return false;
  return VALID_SUFFIX_RE.test(m[2].trim());
}

// Parse universal chord articulations: [G*] (single strum), [Gx]/[G!] (strum & mute), [N.C.] (stop)
export function parseChordToken(rawToken) {
  const clean = String(rawToken || '').trim();
  if (!clean) {
    return { base: '', art: '', playable: false };
  }
  if (/^N\.?C\.?$/i.test(clean)) {
    return { base: 'N.C.', art: 'nc', playable: false };
  }

  const artMatch = clean.match(/^(.+?)(\*|!|[xX])$/);
  if (artMatch) {
    const candidateBase = artMatch[1].trim();
    if (isPlayableChord(candidateBase)) {
      return {
        base: candidateBase,
        art: artMatch[2] === '*' ? 'strum' : 'mute',
        playable: true
      };
    }
  }

  return {
    base: clean,
    art: '',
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

export function getChordsForKey(key = 'G') {
  const parts = parseKeyParts(key) || { root: 'G', isMinor: false };
  const rootIdx = NOTE_INDEX[parts.root];
  if (rootIdx === undefined) return ['G', 'Am', 'Bm', 'C', 'D', 'Em', 'D7'];

  const fullKey = parts.root + (parts.isMinor ? 'm' : '');
  const useFlats = parts.isMinor
    ? FLAT_MINOR_KEYS.has(fullKey) || parts.root.includes('b')
    : FLAT_MAJOR_KEYS.has(fullKey) || parts.root.includes('b');
  const scale = useFlats ? NOTES_FLAT : NOTES_SHARP;
  const n = offset => scale[(rootIdx + offset) % 12];

  if (parts.isMinor) {
    return [
      `${n(0)}m`,
      n(3),
      `${n(5)}m`,
      `${n(7)}m`,
      n(8),
      n(10),
      `${n(7)}7`
    ];
  }

  return [
    n(0),
    `${n(2)}m`,
    `${n(4)}m`,
    n(5),
    n(7),
    `${n(9)}m`,
    `${n(7)}7`
  ];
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
  const trimmed = String(line || '').trim();
  if (!trimmed || !trimmed.includes('|') || !trimmed.includes('[')) return false;
  if (isTabLine(trimmed)) return false;

  // Strip [Chord] tokens and optional repeat markers; only bar/rhythm punctuation may remain
  const withoutChords = trimmed.replace(/\[[^\]]+\]/g, ' ');
  const withoutRepeats = withoutChords.replace(/(?:\(\s*)?(?:[xX×]\s*\d+|\d+\s*[xX×])(?:\s*\))?/g, ' ');
  return /^[\s|/:%\-–—•·,]+$/.test(withoutRepeats);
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

function renderBarProgressionLineHtml(line, semitones, useFlats, chordsSet) {
  let working = String(line || '').trim();
  let repeatLabel = '';

  // Extract optional trailing repeat marker (e.g. x2, ×4, (x2), 2x)
  const repeatMatch = working.match(/(?:\s*\(?\s*(?:[xX×]\s*(\d+)|(\d+)\s*[xX×])\s*\)?)\s*$/);
  if (repeatMatch) {
    const count = repeatMatch[1] || repeatMatch[2];
    repeatLabel = `×${count}`;
    working = working.slice(0, repeatMatch.index).trim();
  }

  // Normalize repeat colons (|: and :|) to clean bar dividers
  working = working.replace(/\|:/g, '|').replace(/:\|/g, '|');

  const rawMeasures = working.split('|').map(m => m.trim());
  if (rawMeasures.length && rawMeasures[0] === '') rawMeasures.shift();
  if (rawMeasures.length && rawMeasures[rawMeasures.length - 1] === '') rawMeasures.pop();

  const barCells = [];

  for (const measure of rawMeasures) {
    if (!measure) continue;

    const tokens = [];
    const tokenRe = /\[([^\]]+)\]|(%|\/)/g;
    let m;
    let chordCount = 0;
    let hasBeatSlash = false;

    while ((m = tokenRe.exec(measure)) !== null) {
      if (m[1] !== undefined) {
        const chordHtml = renderChordLabelHtml(m[1], semitones, useFlats, chordsSet);
        if (chordHtml) {
          tokens.push(chordHtml);
          chordCount++;
        }
      } else if (m[2] === '%') {
        tokens.push('<span class="bar-same" title="Repeat previous bar">%</span>');
      } else if (m[2] === '/') {
        hasBeatSlash = true;
        tokens.push('<span class="bar-beat" title="Beat slash" aria-hidden="true">/</span>');
      }
    }

    if (!tokens.length) continue;

    // Insert subtle middle dot for Half Bar (exact 2-chord measure without explicit slash)
    let innerHtml;
    if (chordCount === 2 && tokens.length === 2 && !hasBeatSlash) {
      innerHtml = `${tokens[0]}<span class="bar-half-dot" aria-hidden="true">·</span>${tokens[1]}`;
    } else {
      innerHtml = tokens.join('');
    }

    const barClass = chordCount >= 3
      ? 'multi-bar'
      : (chordCount === 2 ? 'half-bar' : 'full-bar');

    barCells.push(`<span class="bar-cell ${barClass}">${innerHtml}</span>`);
  }

  if (!barCells.length) return '';

  const repeatHtml = repeatLabel
    ? `<span class="bar-repeat" aria-label="Repeat ${repeatLabel}">${escapeHtml(repeatLabel)}</span>`
    : '';

  // Wrap cells in .bar-group so trailing ×2 badge never removes the closing bar line
  return `<div class="song-line bar-line"><span class="bar-group">${barCells.join('')}</span>${repeatHtml}</div>`;
}

function parseLyricChordLine(line) {
  const items = [];
  const re = /\[([^\]]+)\]|(\|)/g;
  let lastIdx = 0;
  let match;

  const appendText = text => {
    if (!text) return;
    const last = items[items.length - 1];
    if (!last || last.type === 'bar') {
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
    } else if (match[2] === '|') {
      items.push({ type: 'bar' });
    }
    lastIdx = re.lastIndex;
  }

  if (lastIdx < line.length) {
    appendText(line.slice(lastIdx));
  }

  // Trim whitespace sitting directly against inline bar dividers so bars stay compact
  const cleaned = [];
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    if (cur.type === 'bar') {
      cleaned.push(cur);
      continue;
    }
    const prevIsBar = items[i - 1]?.type === 'bar';
    const nextIsBar = items[i + 1]?.type === 'bar';

    let text = cur.text;
    if (prevIsBar) text = text.replace(/^\s+/, '');
    if (nextIsBar) text = text.replace(/\s+$/, '');

    if (!cur.chord && !text && (prevIsBar || nextIsBar)) {
      continue;
    }
    cleaned.push({ type: 'segment', chord: cur.chord, text });
  }

  return cleaned;
}

export function renderSongHtml(content, semitones = 0, useFlats = false) {
  const rawLines = String(content || '').replace(/\r\n?/g, '\n').split('\n');
  const chordsSet = new Set();
  const out = [];

  let inTabBlock = false;
  let tabBuffer = [];

  const flushTabBuffer = () => {
    if (!tabBuffer.length) return;
    out.push(`<pre class="tab-block">${escapeHtml(tabBuffer.join('\n'))}</pre>`);
    tabBuffer = [];
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();

    // Explicit ChordPro tab block end
    if (inTabBlock) {
      if (/^\{(?:eot|end_of_tab|\/tab)\}$/i.test(trimmed)) {
        inTabBlock = false;
        flushTabBuffer();
      } else {
        tabBuffer.push(line);
      }
      continue;
    }

    // Explicit ChordPro tab block start
    if (/^\{(?:sot|start_of_tab|tab)\}$/i.test(trimmed)) {
      flushTabBuffer();
      inTabBlock = true;
      continue;
    }

    // Auto-detected guitar tab lines
    if (isTabLine(line)) {
      tabBuffer.push(line);
      continue;
    } else if (tabBuffer.length) {
      flushTabBuffer();
    }

    // Empty line
    if (!trimmed) {
      out.push('<div class="empty-line"></div>');
      continue;
    }

    // Comment directive: {c: ...} or {comment: ...}
    const commentMatch = trimmed.match(/^\{(?:c|comment)\s*:\s*(.+?)\}$/i);
    if (commentMatch) {
      out.push(`<div class="comment-line">${escapeHtml(commentMatch[1].trim())}</div>`);
      continue;
    }

    // Chorus shorthand directives
    if (/^\{(?:soc|start_of_chorus)\}$/i.test(trimmed)) {
      out.push('<div class="section-heading">Chorus</div>');
      continue;
    }
    if (/^\{(?:eoc|end_of_chorus)\}$/i.test(trimmed)) {
      continue;
    }

    // Section heading: {Intro}, {Verse 1}, {Chorus}, {Solo}, etc.
    const sectionMatch = trimmed.match(/^\{([^{}:]+)\}$/);
    if (sectionMatch) {
      out.push(`<div class="section-heading">${escapeHtml(sectionMatch[1].trim())}</div>`);
      continue;
    }

    // Bar progression line: | [G] | [Em] | [C] [D] | [G] | x2
    if (isBarProgressionLine(line)) {
      const barHtml = renderBarProgressionLineHtml(line, semitones, useFlats, chordsSet);
      if (barHtml) {
        out.push(barHtml);
        continue;
      }
    }

    // Standard lyric / chord line (with optional inline | bar dividers)
    const items = parseLyricChordLine(line);
    const hasChords = items.some(it => it.type === 'segment' && Boolean(it.chord));
    const hasBars = items.some(it => it.type === 'bar');
    const hasLyrics = items.some(it => it.type === 'segment' && Boolean(it.text.trim()));

    if (hasChords && !hasLyrics && !hasBars) {
      const chordEls = items
        .filter(it => it.type === 'segment' && it.chord)
        .map(it => renderChordLabelHtml(it.chord, semitones, useFlats, chordsSet))
        .join('');
      out.push(`<div class="song-line chord-only">${chordEls}</div>`);
      continue;
    }

    if (!hasChords) {
      out.push(`<div class="song-line"><span class="lyric-text">${escapeHtml(line)}</span></div>`);
      continue;
    }

    const lineHtml = items.map(it => {
      if (it.type === 'bar') {
        return '<span class="inline-bar-sep" aria-hidden="true"></span>';
      }
      const chordHtml = it.chord
        ? renderChordLabelHtml(it.chord, semitones, useFlats, chordsSet)
        : '<span class="chord-label empty-chord" aria-hidden="true">&nbsp;</span>';
      const lyricHtml = `<span class="lyric-text">${escapeHtml(it.text || ' ')}</span>`;
      return `<span class="chord-segment">${chordHtml}${lyricHtml}</span>`;
    }).join('');

    out.push(`<div class="song-line${hasBars ? ' has-inline-bars' : ''}">${lineHtml}</div>`);
  }

  flushTabBuffer();

  return {
    html: out.join(''),
    chords: Array.from(chordsSet)
  };
}

function getStrumBeatLabels(count, grid = 'auto', isHalfBar = false) {
  const cycle = (pattern, n) => Array.from({ length: n }, (_, i) => pattern[i % pattern.length]);

  if (grid === '16th') {
    const seq = isHalfBar
      ? ['1', 'e', '&', 'a', '2', 'e', '&', 'a']
      : ['1', 'e', '&', 'a', '2', 'e', '&', 'a', '3', 'e', '&', 'a', '4', 'e', '&', 'a'];
    return cycle(seq, count);
  }
  if (grid === '8th') {
    const seq = isHalfBar
      ? ['1', '&', '2', '&']
      : ['1', '&', '2', '&', '3', '&', '4', '&'];
    return cycle(seq, count);
  }
  if (grid === '3/4') {
    return cycle(['1', '&', '2', '&', '3', '&'], count);
  }
  if (grid === '6/8') {
    return cycle(['1', '2', '3', '4', '5', '6'], count);
  }

  // Auto mode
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

export function renderStrummingHtml(patternStr, grid = 'auto', options = {}) {
  const { isHalfBar = false } = options;
  const raw = String(patternStr || '').trim();
  if (!raw) return '';

  // Normalize arrow glyphs into D/U/X so both text and symbols parse cleanly
  const normalized = raw
    .replace(/↓/g, 'D')
    .replace(/↑/g, 'U')
    .replace(/[✕×]/g, 'X');

  // Descriptive text note (e.g. "Fingerpicking" or "Slow Waltz")
  const hasNonStrumWord = /[A-CE-TVWYZ]{3,}/i.test(normalized);
  const strokeMatches = normalized.match(/[DUXdux]/g) || [];
  if (hasNonStrumWord || !strokeMatches.length) {
    return `<div class="strum-visual"><span class="strum-text-note">${escapeHtml(raw)}</span></div>`;
  }

  const hasExplicitRest = /[-._·]/.test(normalized);
  const hasManualBar = normalized.includes('|');
  const tokens = [];

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === 'D' || ch === 'd') {
      tokens.push({ type: 'down' });
    } else if (ch === 'U' || ch === 'u') {
      tokens.push({ type: 'up' });
    } else if (ch === 'X' || ch === 'x') {
      tokens.push({ type: 'mute' });
    } else if (ch === '-' || ch === '.' || ch === '_' || ch === '·') {
      tokens.push({ type: 'rest' });
    } else if (ch === '|') {
      tokens.push({ type: 'bar' });
    } else if (/\s/.test(ch) && !hasExplicitRest) {
      if (tokens.length && tokens[tokens.length - 1].type !== 'gap' && tokens[tokens.length - 1].type !== 'bar') {
        tokens.push({ type: 'gap' });
      }
    }
  }

  while (tokens.length && tokens[tokens.length - 1].type === 'gap') {
    tokens.pop();
  }

  const beatCount = tokens.filter(t => t.type !== 'bar' && t.type !== 'gap').length;
  const effectiveGrid = grid === 'auto' && beatCount >= 13 && beatCount <= 16 ? '16th' : grid;
  const is16th = effectiveGrid === '16th' || (grid === 'auto' && isHalfBar && beatCount > 4 && beatCount <= 8);
  const labels = getStrumBeatLabels(beatCount, grid, isHalfBar);

  // Auto Half-Bar dashed divider before Beat 3 for standard 4/4 patterns (8th: idx 4, 16th: idx 8)
  let halfBarSplitIdx = -1;
  if (!isHalfBar && !hasManualBar && grid !== '3/4' && grid !== '6/8') {
    if (is16th && beatCount === 16) halfBarSplitIdx = 8;
    else if (!is16th && beatCount === 8) halfBarSplitIdx = 4;
  }

  let beatIdx = 0;
  const pieces = [];

  for (const tok of tokens) {
    if (tok.type === 'bar') {
      pieces.push('<span class="strum-divider" aria-hidden="true"></span>');
      continue;
    }
    if (tok.type === 'gap') {
      pieces.push('<span class="strum-gap" aria-hidden="true"></span>');
      continue;
    }

    if (beatIdx === halfBarSplitIdx) {
      pieces.push('<span class="strum-half-divider" title="Half Bar (Beat 3)" aria-hidden="true"></span>');
    } else if (is16th && beatIdx > 0 && beatIdx % 4 === 0 && !hasManualBar) {
      pieces.push('<span class="strum-beat-sep" aria-hidden="true"></span>');
    }

    const label = labels[beatIdx] || '';
    const isMainBeat = /^\d+$/.test(label);
    const beatCls = isMainBeat ? 'strum-beat main-beat' : 'strum-beat';
    beatIdx++;

    if (tok.type === 'down') {
      pieces.push(`<span class="strum-step down${is16th ? ' compact' : ''}" title="Down strum"><span class="strum-arrow">↓</span><span class="${beatCls}">${label}</span></span>`);
    } else if (tok.type === 'up') {
      pieces.push(`<span class="strum-step up${is16th ? ' compact' : ''}" title="Up strum"><span class="strum-arrow">↑</span><span class="${beatCls}">${label}</span></span>`);
    } else if (tok.type === 'mute') {
      pieces.push(`<span class="strum-step mute${is16th ? ' compact' : ''}" title="Mute / Chuck"><span class="strum-arrow">✕</span><span class="${beatCls}">${label}</span></span>`);
    } else {
      pieces.push(`<span class="strum-step rest${is16th ? ' compact' : ''}" title="Rest / Hold"><span class="strum-arrow">·</span><span class="${beatCls}">${label}</span></span>`);
    }
  }

  return `<div class="strum-visual${is16th ? ' is-16th' : ''}" aria-label="Strumming pattern ${escapeHtml(raw)}">${pieces.join('')}</div>`;
}

export function renderStrummingStripHtml(mainPattern, halfPattern = '', grid = 'auto') {
  const main = String(mainPattern || '').trim();
  const half = String(halfPattern || '').trim();
  if (!main && !half) return '';

  const rows = [];
  if (main) {
    const labelHtml = half ? '<span class="strum-row-label">Full Bar</span>' : '';
    rows.push(`<div class="strum-strip-row">${labelHtml}${renderStrummingHtml(main, grid, { isHalfBar: false })}</div>`);
  }
  if (half) {
    rows.push(`<div class="strum-strip-row half-row"><span class="strum-row-label">Half Bar</span>${renderStrummingHtml(half, grid, { isHalfBar: true })}</div>`);
  }
  return rows.join('');
}

function isChordsOverLyricsLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.includes('[') || isTabLine(trimmed)) return false;
  if (/^\{.*\}$/.test(trimmed)) return false;

  const parts = trimmed.split(/\s+/);
  let chordHits = 0;
  for (const p of parts) {
    if (/^[|/:%\-–—()]+$/.test(p) || /^[xX×]\d+$/.test(p)) continue;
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
      if (/^\{(?:eot|end_of_tab|\/tab)\}$/i.test(trimmed)) inTab = false;
      continue;
    }
    if (/^\{(?:sot|start_of_tab|tab)\}$/i.test(trimmed)) {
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
        // Merge chord positions onto the lyric line directly below
        const placements = [];
        const re = /\S+/g;
        let m;
        while ((m = re.exec(line)) !== null) {
          const parsed = parseChordToken(m[0]);
          if (parsed.playable || parsed.art === 'nc') {
            placements.push({ idx: m.index, chord: m[0] });
          }
        }

        let merged = next;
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
        // Standalone chord or bar progression line
        const wrapped = line.replace(/\S+/g, tok => {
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
      if (/^\{(?:eot|end_of_tab|\/tab)\}$/i.test(trimmed)) inTab = false;
      continue;
    }
    if (/^\{(?:sot|start_of_tab|tab)\}$/i.test(trimmed)) {
      inTab = true;
      continue;
    }
    if (isTabLine(line) || isBarProgressionLine(line)) continue;
    if (/^\{.*\}$/.test(trimmed)) continue;

    const plain = line.replace(/\[[^\]]+\]/g, '').replace(/\|/g, ' ').trim();
    if (plain) kept.push(plain);
  }

  return kept.join(' ');
}