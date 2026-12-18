let fullDb = null;
let dbLoadPromise = null;

export const CHORD_ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const COMMON_SUFFIX_ORDER = [
  'major', 'minor', '7', 'maj7', 'm7', 'sus2', 'sus4', 'add9', '5', '6', 'dim', 'aug'
];
const COMMON_SUFFIX_SET = new Set(COMMON_SUFFIX_ORDER);

const DB_KEY_MAP = {
  'C': 'C', 'B#': 'C',
  'C#': 'Csharp', 'Db': 'Csharp',
  'D': 'D',
  'D#': 'Eb', 'Eb': 'Eb',
  'E': 'E', 'Fb': 'E',
  'F': 'F', 'E#': 'F',
  'F#': 'Fsharp', 'Gb': 'Fsharp',
  'G': 'G',
  'G#': 'Ab', 'Ab': 'Ab',
  'A': 'A',
  'A#': 'Bb', 'Bb': 'Bb',
  'B': 'B', 'Cb': 'B'
};

const FALLBACK_ROOT_MAP = {
  'C': 'C', 'B#': 'C',
  'C#': 'C#', 'Db': 'C#',
  'D': 'D',
  'D#': 'Eb', 'Eb': 'Eb',
  'E': 'E', 'Fb': 'E',
  'F': 'F', 'E#': 'F',
  'F#': 'F#', 'Gb': 'F#',
  'G': 'G',
  'G#': 'Ab', 'Ab': 'Ab',
  'A': 'A',
  'A#': 'Bb', 'Bb': 'Bb',
  'B': 'B', 'Cb': 'B'
};

const ENHARMONIC_BASS = {
  'C#': ['C#', 'Db'], 'Db': ['Db', 'C#'],
  'D#': ['Eb', 'D#'], 'Eb': ['Eb', 'D#'],
  'F#': ['F#', 'Gb'], 'Gb': ['Gb', 'F#'],
  'G#': ['Ab', 'G#'], 'Ab': ['Ab', 'G#'],
  'A#': ['Bb', 'A#'], 'Bb': ['Bb', 'A#'],
  'B#': ['C'], 'E#': ['F'], 'Cb': ['B'], 'Fb': ['E']
};

const SUFFIX_ALIASES = {
  '': 'major',
  'M': 'major',
  'maj': 'major',
  'm': 'minor',
  'min': 'minor',
  '-': 'minor',
  'sus': 'sus4',
  'sus24': 'sus2sus4',
  'M7': 'maj7',
  'Δ': 'maj7',
  'Δ7': 'maj7',
  'M9': 'maj9',
  'M11': 'maj11',
  'M13': 'maj13',
  'min7': 'm7',
  '-7': 'm7',
  'min9': 'm9',
  'min6': 'm6',
  'min11': 'm11',
  'm(maj7)': 'mmaj7',
  'minmaj7': 'mmaj7',
  'mM7': 'mmaj7',
  '°': 'dim',
  'o': 'dim',
  '°7': 'dim7',
  'o7': 'dim7',
  'ø': 'm7b5',
  'ø7': 'm7b5',
  'm7-5': 'm7b5',
  '+': 'aug',
  '+7': 'aug7',
  '7+': 'aug7',
  '7#5': 'aug7',
  '7alt': 'alt',
  '6/9': '69',
  'm6/9': 'm69',
  'add2': 'add9',
  '2': 'add9',
  'add4': 'add11',
  'm(add9)': 'madd9'
};

// Built-in fallback shapes used only if ./guitar.json is missing
const FALLBACK_CHORDS = {
  'C': [{ frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], baseFret: 1, barres: [] }],
  'Cm': [{ frets: [-1, 1, 3, 3, 2, 1], fingers: [0, 1, 3, 4, 2, 1], baseFret: 3, barres: [1] }],
  'C7': [{ frets: [-1, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0], baseFret: 1, barres: [] }],
  'Cmaj7': [{ frets: [-1, 3, 2, 0, 0, 0], fingers: [0, 3, 2, 0, 0, 0], baseFret: 1, barres: [] }],
  'Cadd9': [{ frets: [-1, 3, 2, 0, 3, 3], fingers: [0, 2, 1, 0, 3, 4], baseFret: 1, barres: [] }],
  'C#': [{ frets: [-1, 1, 3, 3, 3, 1], fingers: [0, 1, 2, 3, 4, 1], baseFret: 4, barres: [1] }],
  'C#m': [{ frets: [-1, 1, 3, 3, 2, 1], fingers: [0, 1, 3, 4, 2, 1], baseFret: 4, barres: [1] }],
  'D': [{ frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], baseFret: 1, barres: [] }],
  'Dm': [{ frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], baseFret: 1, barres: [] }],
  'D7': [{ frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3], baseFret: 1, barres: [] }],
  'Dm7': [{ frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1], baseFret: 1, barres: [1] }],
  'Dsus4': [{ frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 2, 3], baseFret: 1, barres: [] }],
  'D/F#': [{ frets: [2, -1, 0, 2, 3, 2], fingers: [1, 0, 0, 2, 4, 3], baseFret: 1, barres: [] }],
  'Eb': [{ frets: [-1, -1, 1, 3, 4, 3], fingers: [0, 0, 1, 2, 4, 3], baseFret: 1, barres: [] }],
  'Ebm': [{ frets: [-1, -1, 1, 3, 4, 2], fingers: [0, 0, 1, 3, 4, 2], baseFret: 1, barres: [] }],
  'E': [{ frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0], baseFret: 1, barres: [] }],
  'Em': [{ frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], baseFret: 1, barres: [] }],
  'E7': [{ frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0], baseFret: 1, barres: [] }],
  'Em7': [{ frets: [0, 2, 2, 0, 3, 0], fingers: [0, 1, 2, 0, 3, 0], baseFret: 1, barres: [] }],
  'F': [{ frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], baseFret: 1, barres: [1] }],
  'Fm': [{ frets: [1, 3, 3, 1, 1, 1], fingers: [1, 3, 4, 1, 1, 1], baseFret: 1, barres: [1] }],
  'Fmaj7': [{ frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], baseFret: 1, barres: [] }],
  'F#': [{ frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], baseFret: 2, barres: [1] }],
  'F#m': [{ frets: [1, 3, 3, 1, 1, 1], fingers: [1, 3, 4, 1, 1, 1], baseFret: 2, barres: [1] }],
  'G': [{ frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3], baseFret: 1, barres: [] }],
  'Gm': [{ frets: [1, 3, 3, 1, 1, 1], fingers: [1, 3, 4, 1, 1, 1], baseFret: 3, barres: [1] }],
  'G7': [{ frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1], baseFret: 1, barres: [] }],
  'Ab': [{ frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], baseFret: 4, barres: [1] }],
  'Abm': [{ frets: [1, 3, 3, 1, 1, 1], fingers: [1, 3, 4, 1, 1, 1], baseFret: 4, barres: [1] }],
  'A': [{ frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0], baseFret: 1, barres: [] }],
  'Am': [{ frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], baseFret: 1, barres: [] }],
  'A7': [{ frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 2, 0, 3, 0], baseFret: 1, barres: [] }],
  'Am7': [{ frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0], baseFret: 1, barres: [] }],
  'Bb': [{ frets: [-1, 1, 3, 3, 3, 1], fingers: [0, 1, 2, 3, 4, 1], baseFret: 1, barres: [1] }],
  'Bbm': [{ frets: [-1, 1, 3, 3, 2, 1], fingers: [0, 1, 3, 4, 2, 1], baseFret: 1, barres: [1] }],
  'B': [{ frets: [-1, 1, 3, 3, 3, 1], fingers: [0, 1, 2, 3, 4, 1], baseFret: 2, barres: [1] }],
  'Bm': [{ frets: [-1, 1, 3, 3, 2, 1], fingers: [0, 1, 3, 4, 2, 1], baseFret: 2, barres: [1] }],
  'B7': [{ frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4], baseFret: 1, barres: [] }]
};

export async function loadChordDatabase() {
  if (fullDb) return true;
  if (dbLoadPromise) return dbLoadPromise;

  dbLoadPromise = (async () => {
    try {
      const res = await fetch('./guitar.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data && data.chords) {
        fullDb = data;
        return true;
      }
    } catch (err) {
      console.warn('Full guitar.json not loaded, using built-in fallback chords:', err.message);
    } finally {
      dbLoadPromise = null;
    }
    return false;
  })();

  return dbLoadPromise;
}

export function isFullDatabaseLoaded() {
  return Boolean(fullDb);
}

function parseFretArray(raw) {
  if (Array.isArray(raw)) {
    return raw.slice(0, 6).map(v => {
      if (v === 'x' || v === 'X' || v === null || v === undefined) return -1;
      const n = Number(v);
      return Number.isNaN(n) ? -1 : n;
    });
  }
  if (typeof raw === 'string') {
    return raw.trim().split('').slice(0, 6).map(ch => {
      if (ch === 'x' || ch === 'X') return -1;
      const n = parseInt(ch, 16);
      return Number.isNaN(n) ? -1 : n;
    });
  }
  return [-1, -1, -1, -1, -1, -1];
}

function parseFingerArray(raw) {
  if (Array.isArray(raw)) {
    return raw.slice(0, 6).map(v => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    });
  }
  if (typeof raw === 'string') {
    return raw.trim().split('').slice(0, 6).map(ch => {
      const n = Number(ch);
      return Number.isFinite(n) && n > 0 ? n : 0;
    });
  }
  return [0, 0, 0, 0, 0, 0];
}

function normalizePosition(pos) {
  const frets = parseFretArray(pos.frets);
  const fingers = parseFingerArray(pos.fingers);
  let baseFret = Number(pos.baseFret) || 1;
  let barres = Array.isArray(pos.barres)
    ? pos.barres.map(Number).filter(n => n > 0)
    : (Number(pos.barres) > 0 ? [Number(pos.barres)] : []);

  const positiveFrets = frets.filter(f => f > 0);
  if (positiveFrets.length) {
    const maxF = Math.max(...positiveFrets);
    const minF = Math.min(...positiveFrets);
    if (maxF > 5 && minF > 1) {
      const shift = minF - 1;
      baseFret += shift;
      for (let i = 0; i < frets.length; i++) {
        if (frets[i] > 0) frets[i] -= shift;
      }
      barres = barres.map(b => b - shift).filter(b => b > 0);
    }
  }

  return { frets, fingers, baseFret, barres };
}

function splitChordSymbol(symbol) {
  const clean = String(symbol || '').trim();
  const match = clean.match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
  if (!match) return null;
  return {
    root: match[1],
    rawSuffix: match[2].trim(),
    bass: match[3] || ''
  };
}

function normalizeSuffix(rawSuffix) {
  if (Object.prototype.hasOwnProperty.call(SUFFIX_ALIASES, rawSuffix)) {
    return SUFFIX_ALIASES[rawSuffix];
  }
  const stripped = rawSuffix.replace(/[()]/g, '');
  if (Object.prototype.hasOwnProperty.call(SUFFIX_ALIASES, stripped)) {
    return SUFFIX_ALIASES[stripped];
  }
  return stripped;
}

function isMinorSuffix(suffix) {
  return (suffix === 'minor' || suffix.startsWith('m') || suffix.startsWith('-'))
    && !suffix.startsWith('maj');
}

function getChordCategory(suffix) {
  if (String(suffix).includes('/')) return 'slash';
  if (COMMON_SUFFIX_SET.has(suffix)) return 'common';
  return 'extended';
}

function formatChordDisplayName(root, suffix) {
  if (suffix === 'major') return root;
  if (suffix === 'minor') return `${root}m`;
  return `${root}${suffix}`;
}

function findInFullDb(root, rawSuffix, bass) {
  if (!fullDb || !fullDb.chords) return null;
  const dbKey = DB_KEY_MAP[root];
  if (!dbKey || !Array.isArray(fullDb.chords[dbKey])) return null;

  const list = fullDb.chords[dbKey];
  const baseSuffix = normalizeSuffix(rawSuffix);

  // 1. Try exact slash chord suffix first (e.g., "/F#", "m/G", "7/G")
  if (bass) {
    const bassForms = ENHARMONIC_BASS[bass] || [bass];
    const prefix = baseSuffix === 'major' ? '' : (baseSuffix === 'minor' ? 'm' : baseSuffix);
    for (const b of bassForms) {
      const target = `${prefix}/${b}`;
      const hit = list.find(c => c.suffix === target);
      if (hit && Array.isArray(hit.positions) && hit.positions.length) {
        return { positions: hit.positions.map(normalizePosition), exactBass: true };
      }
    }
  }

  // 2. Try exact suffix match
  const exact = list.find(c => c.suffix === baseSuffix)
    || list.find(c => c.suffix.toLowerCase() === baseSuffix.toLowerCase());
  if (exact && Array.isArray(exact.positions) && exact.positions.length) {
    return { positions: exact.positions.map(normalizePosition), exactBass: !bass };
  }

  // 2b. Graceful suspended fallback (e.g. Absus2sus4 omitted from guitar.json -> sus4/sus)
  if (baseSuffix === 'sus2sus4') {
    const susFallback = list.find(c => c.suffix === 'sus4') || list.find(c => c.suffix === 'sus');
    if (susFallback && Array.isArray(susFallback.positions) && susFallback.positions.length) {
      return { positions: susFallback.positions.map(normalizePosition), exactBass: false, simplified: true };
    }
  }

  // 3. Fallback to basic minor or major shape for unrecognized extensions
  const fallbackSuffix = isMinorSuffix(baseSuffix) ? 'minor' : 'major';
  const basicHit = list.find(c => c.suffix === fallbackSuffix);
  if (basicHit && Array.isArray(basicHit.positions) && basicHit.positions.length) {
    return { positions: basicHit.positions.map(normalizePosition), exactBass: false, simplified: true };
  }

  return null;
}

export function getChordPositions(chordName) {
  const clean = String(chordName || '').trim();
  const parsed = splitChordSymbol(clean);
  if (!parsed) {
    return { name: clean, positions: [], simplified: false };
  }

  const dbHit = findInFullDb(parsed.root, parsed.rawSuffix, parsed.bass);
  if (dbHit) {
    return {
      name: clean,
      positions: dbHit.positions,
      simplified: Boolean(dbHit.simplified || !dbHit.exactBass)
    };
  }

  // Fallback dictionary lookup when guitar.json is unavailable
  const canonicalRoot = FALLBACK_ROOT_MAP[parsed.root] || parsed.root;
  const canonicalBass = parsed.bass ? (FALLBACK_ROOT_MAP[parsed.bass] || parsed.bass) : '';
  const canonicalName = canonicalRoot + parsed.rawSuffix + (canonicalBass ? `/${canonicalBass}` : '');

  if (FALLBACK_CHORDS[clean]) {
    return {
      name: clean,
      positions: FALLBACK_CHORDS[clean].map(normalizePosition),
      simplified: false
    };
  }

  if (FALLBACK_CHORDS[canonicalName]) {
    return {
      name: clean,
      positions: FALLBACK_CHORDS[canonicalName].map(normalizePosition),
      simplified: false
    };
  }

  const baseSuffix = normalizeSuffix(parsed.rawSuffix);
  const rootOnly = canonicalRoot + (isMinorSuffix(baseSuffix) ? 'm' : '');
  if (FALLBACK_CHORDS[rootOnly]) {
    return {
      name: clean,
      positions: FALLBACK_CHORDS[rootOnly].map(normalizePosition),
      simplified: rootOnly !== canonicalName
    };
  }

  return { name: clean, positions: [], simplified: false };
}

function getCatalogEntriesForRoot(root) {
  const canonicalRoot = FALLBACK_ROOT_MAP[root] || 'C';
  const dbKey = DB_KEY_MAP[canonicalRoot];

  if (fullDb && fullDb.chords && Array.isArray(fullDb.chords[dbKey])) {
    return fullDb.chords[dbKey]
      .filter(entry => Array.isArray(entry.positions) && entry.positions.length > 0)
      .map(entry => {
        const positions = entry.positions.map(normalizePosition);
        return {
          name: formatChordDisplayName(canonicalRoot, entry.suffix),
          root: canonicalRoot,
          suffix: entry.suffix,
          category: getChordCategory(entry.suffix),
          positions,
          voicingCount: positions.length,
          simplified: false
        };
      });
  }

  // Fallback list when guitar.json has not loaded yet
  const items = [];
  for (const [name, rawPositions] of Object.entries(FALLBACK_CHORDS)) {
    const parsed = splitChordSymbol(name);
    if (!parsed || (FALLBACK_ROOT_MAP[parsed.root] || parsed.root) !== canonicalRoot) continue;
    const baseSuffix = normalizeSuffix(parsed.rawSuffix);
    const fullSuffix = parsed.bass
      ? `${baseSuffix === 'major' ? '' : (baseSuffix === 'minor' ? 'm' : baseSuffix)}/${parsed.bass}`
      : baseSuffix;
    const positions = rawPositions.map(normalizePosition);
    items.push({
      name,
      root: canonicalRoot,
      suffix: fullSuffix,
      category: getChordCategory(fullSuffix),
      positions,
      voicingCount: positions.length,
      simplified: false
    });
  }
  return items;
}

export function getChordsLibraryList({
  root = 'C',
  category = 'common',
  search = '',
  keyChords = null
} = {}) {
  const q = String(search || '').trim();

  // 1. Instant global chord search across all 12 keys
  if (q) {
    const qLower = q.toLowerCase();
    const results = [];
    const seen = new Set();

    // Direct lookup first (handles enharmonic inputs like Db, G#, D#m7, Fmaj7)
    const directParsed = splitChordSymbol(q.charAt(0).toUpperCase() + q.slice(1));
    if (directParsed) {
      const normalizedInput = directParsed.root + directParsed.rawSuffix + (directParsed.bass ? `/${directParsed.bass}` : '');
      const hit = getChordPositions(normalizedInput);
      if (hit.positions.length && !hit.simplified) {
        const suffix = normalizeSuffix(directParsed.rawSuffix) + (directParsed.bass ? `/${directParsed.bass}` : '');
        results.push({
          name: normalizedInput,
          root: FALLBACK_ROOT_MAP[directParsed.root] || directParsed.root,
          suffix,
          category: getChordCategory(suffix),
          positions: hit.positions,
          voicingCount: hit.positions.length,
          simplified: false
        });
        seen.add(normalizedInput.toLowerCase());
      }
    }

    const prefixMatches = [];
    const containsMatches = [];

    for (const r of CHORD_ROOTS) {
      for (const item of getCatalogEntriesForRoot(r)) {
        const lower = item.name.toLowerCase();
        if (seen.has(lower)) continue;
        if (lower.startsWith(qLower)) {
          seen.add(lower);
          prefixMatches.push(item);
        } else if (lower.includes(qLower)) {
          seen.add(lower);
          containsMatches.push(item);
        }
      }
    }

    const sortByMusicalPriority = (a, b) => {
      const aCommon = COMMON_SUFFIX_SET.has(a.suffix) ? 0 : 1;
      const bCommon = COMMON_SUFFIX_SET.has(b.suffix) ? 0 : 1;
      if (aCommon !== bCommon) return aCommon - bCommon;
      return a.name.length - b.name.length || a.name.localeCompare(b.name);
    };

    prefixMatches.sort(sortByMusicalPriority);
    containsMatches.sort(sortByMusicalPriority);

    return [...results, ...prefixMatches, ...containsMatches].slice(0, 60);
  }

  // 2. Diatonic "In Key" family view (supports both strings and { chord, degree } entries)
  if (category === 'inKey' && Array.isArray(keyChords)) {
    const seen = new Set();
    const list = [];
    for (const entry of keyChords) {
      const chordName = typeof entry === 'string' ? entry : entry?.chord;
      const degree = typeof entry === 'object' && entry ? String(entry.degree || '') : '';
      const clean = String(chordName || '').trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      const hit = getChordPositions(clean);
      if (!hit.positions.length) continue;
      list.push({
        name: clean,
        root,
        suffix: '',
        degree,
        category: 'inKey',
        positions: hit.positions,
        voicingCount: hit.positions.length,
        simplified: hit.simplified
      });
    }
    return list;
  }

  // 3. Browse by root & category ('common' | 'extended' | 'slash' | 'all')
  const entries = getCatalogEntriesForRoot(root);

  if (category === 'common') {
    return entries
      .filter(item => item.category === 'common')
      .sort((a, b) => COMMON_SUFFIX_ORDER.indexOf(a.suffix) - COMMON_SUFFIX_ORDER.indexOf(b.suffix));
  }

  if (category === 'extended') {
    return entries.filter(item => item.category === 'extended');
  }

  if (category === 'slash') {
    return entries.filter(item => item.category === 'slash');
  }

  // 'all': Common first in musical order, then Extended, then Slash
  return entries.sort((a, b) => {
    const rank = c => (c === 'common' ? 0 : (c === 'extended' ? 1 : 2));
    const ra = rank(a.category);
    const rb = rank(b.category);
    if (ra !== rb) return ra - rb;
    if (ra === 0) return COMMON_SUFFIX_ORDER.indexOf(a.suffix) - COMMON_SUFFIX_ORDER.indexOf(b.suffix);
    return 0;
  });
}

export function renderChordSvg(position, options = {}) {
  const compact = Boolean(options.compact);
  const leftHanded = Boolean(options.leftHanded);
  const width = options.width || (compact ? 78 : 210);
  const height = options.height || (compact ? 86 : 236);

  const { frets, fingers, baseFret, barres } = normalizePosition(position);
  const maxFret = Math.max(4, ...frets.filter(f => f > 0));
  const numFrets = Math.min(Math.max(maxFret, 4), 6);

  const left = 48;
  const top = 34;
  const stringGap = 24;
  const fretGap = numFrets >= 6 ? 24 : (numFrets === 5 ? 29 : 34);
  const boardWidth = stringGap * 5;
  const boardHeight = fretGap * numFrets;
  const right = left + boardWidth;
  const getCol = s => (leftHanded ? (5 - s) : s);
  const getStringX = s => left + getCol(s) * stringGap;

  const svg = [];
  svg.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 206" width="${width}" height="${height}" role="img" aria-label="Guitar chord diagram">`);

  // Nut or base fret indicator
  if (baseFret <= 1) {
    svg.push(`<line x1="${left - 1}" y1="${top}" x2="${right + 1}" y2="${top}" stroke="var(--dl-text, #f3f4f6)" stroke-width="5" stroke-linecap="round" />`);
  } else {
    svg.push(`<line x1="${left}" y1="${top}" x2="${right}" y2="${top}" stroke="rgb(var(--dl-muted-rgb, 142 151 168) / 0.45)" stroke-width="2" />`);
    svg.push(`<text x="${left - 8}" y="${top + fretGap * 0.5 + 5}" fill="var(--dl-accent, #f59e0b)" font-size="${compact ? 14 : 13}" font-weight="800" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${baseFret}fr</text>`);
  }

  // Horizontal frets
  for (let f = 1; f <= numFrets; f++) {
    const y = top + f * fretGap;
    svg.push(`<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="var(--dl-border, #282e3f)" stroke-width="1.6" />`);
  }

  // Vertical strings (s = 0 is thickest low E; mirrored horizontally for left-handed)
  for (let s = 0; s < 6; s++) {
    const x = getStringX(s);
    const sw = (2.2 - s * 0.22).toFixed(2);
    svg.push(`<line x1="${x}" y1="${top}" x2="${x}" y2="${top + boardHeight}" stroke="rgb(var(--dl-muted-rgb, 142 151 168) / 0.6)" stroke-width="${sw}" />`);
  }

  // Open / Muted string indicators above nut
  for (let s = 0; s < 6; s++) {
    const x = getStringX(s);
    const f = frets[s];
    if (f === 0) {
      svg.push(`<circle cx="${x}" cy="${top - 15}" r="5.5" fill="none" stroke="var(--dl-muted, #8e97a8)" stroke-width="2" />`);
    } else if (f < 0) {
      svg.push(`<path d="M${x - 5} ${top - 20} L${x + 5} ${top - 10} M${x + 5} ${top - 20} L${x - 5} ${top - 10}" stroke="var(--dl-muted, #8e97a8)" stroke-width="2" stroke-linecap="round" />`);
    }
  }

  // Barres
  const barreSet = new Set(barres);
  for (const barreFret of barreSet) {
    if (barreFret < 1 || barreFret > numFrets) continue;
    let minCol = 6;
    let maxCol = -1;
    for (let s = 0; s < 6; s++) {
      if (frets[s] === barreFret) {
        const col = getCol(s);
        if (col < minCol) minCol = col;
        if (col > maxCol) maxCol = col;
      }
    }
    if (maxCol > minCol) {
      const x1 = left + minCol * stringGap;
      const x2 = left + maxCol * stringGap;
      const cy = top + (barreFret - 0.5) * fretGap;
      const r = compact ? 9 : 8.5;
      svg.push(`<rect x="${x1 - r}" y="${cy - r}" width="${(x2 - x1) + r * 2}" height="${r * 2}" rx="${r}" fill="var(--dl-accent, #f59e0b)" />`);
    }
  }

  // Finger dots
  for (let s = 0; s < 6; s++) {
    const f = frets[s];
    if (f < 1 || f > numFrets) continue;
    const x = getStringX(s);
    const cy = top + (f - 0.5) * fretGap;
    const r = compact ? 9.5 : 9;

    svg.push(`<circle cx="${x}" cy="${cy}" r="${r}" fill="var(--dl-accent, #f59e0b)" />`);
    const finger = fingers[s];
    if (!compact && finger > 0) {
      svg.push(`<text x="${x}" y="${cy + 4}" fill="var(--dl-accent-contrast, #0b0d12)" font-size="11" font-weight="800" text-anchor="middle" font-family="Inter, system-ui, sans-serif">${finger}</text>`);
    }
  }

  // String names at bottom in full modal view
  if (!compact) {
    const tuning = ['E', 'A', 'D', 'G', 'B', 'e'];
    for (let s = 0; s < 6; s++) {
      const x = getStringX(s);
      svg.push(`<text x="${x}" y="${top + boardHeight + 17}" fill="var(--dl-muted, #8e97a8)" font-size="11" font-weight="600" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${tuning[s]}</text>`);
    }
  }

  svg.push('</svg>');
  return svg.join('');
}

export function renderUnknownChordSvg(chordName, options = {}) {
  const compact = Boolean(options.compact);
  const width = options.width || (compact ? 78 : 210);
  const height = options.height || (compact ? 86 : 200);
  const safe = String(chordName || '?').replace(/[<>&"]/g, '');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="${width}" height="${height}">
    <rect x="14" y="14" width="152" height="152" rx="12" fill="none" stroke="var(--dl-border, #282e3f)" stroke-width="2" stroke-dasharray="6 5" />
    <text x="90" y="84" fill="var(--dl-accent, #f59e0b)" font-size="22" font-weight="800" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${safe}</text>
    <text x="90" y="112" fill="var(--dl-muted, #8e97a8)" font-size="13" text-anchor="middle" font-family="Inter, system-ui, sans-serif">No diagram</text>
  </svg>`;
}