import {
  isPlayableChord,
  transposeKey,
  shouldUseFlats,
  transposeChord,
  getChordsWithDegreesForKey,
  cycleStrumSlot,
  remapStrumSteps,
  resolveStrumGrid,
  parseStrumSteps,
  serializeStrumSteps,
  getStrumPlaybackInfo,
  renderStrummingHtml,
  renderPracticeStrumGridHtml
} from './parser.js';

import {
  CHORD_ROOTS,
  getChordPositions,
  renderChordSvg,
  renderUnknownChordSvg
} from './chords.js';

const STORAGE_PRACTICE_KEY = 'delights_chords_practice_v2';

const MAJOR_PROGRESSION_PRESETS = [
  { id: 'pop4', label: 'Pop (I–V–vi–IV)', degrees: ['I', 'V', 'vi', 'IV'], bpm: 80 },
  { id: 'classic', label: 'Classic (I–IV–V–I)', degrees: ['I', 'IV', 'V', 'I'], bpm: 76 },
  { id: 'ballad', label: 'Ballad (I–vi–IV–V)', degrees: ['I', 'vi', 'IV', 'V'], bpm: 70 },
  { id: 'modern', label: 'Modern (vi–IV–I–V)', degrees: ['vi', 'IV', 'I', 'V'], bpm: 82 },
  { id: 'smooth', label: 'Smooth (ii–V–I–vi)', degrees: ['ii', 'V', 'I', 'vi'], bpm: 74 },
  { id: 'folk', label: 'Folk (I–IV–vi–V)', degrees: ['I', 'IV', 'vi', 'V'], bpm: 85 }
];

const MINOR_PROGRESSION_PRESETS = [
  { id: 'mAnthem', label: 'Anthem (i–VI–III–VII)', degrees: ['i', 'VI', 'III', 'VII'], bpm: 82 },
  { id: 'mBallad', label: 'Ballad (i–iv–VII–III)', degrees: ['i', 'iv', 'VII', 'III'], bpm: 72 },
  { id: 'mHarmonic', label: 'Harmonic (i–iv–V7–i)', degrees: ['i', 'iv', 'V7', 'i'], bpm: 76 },
  { id: 'mAcoustic', label: 'Acoustic (i–VII–VI–V7)', degrees: ['i', 'VII', 'VI', 'V7'], bpm: 80 }
];

const STRUM_PRESETS = [
  { id: 'folk8', label: '8th Folk', grid: '8th', pattern: 'D- DU -U DU', bpm: 85 },
  { id: 'pop8', label: '8th Pop', grid: '8th', pattern: 'D- D- DU DU', bpm: 95 },
  { id: 'rock8', label: '8th Rock', grid: '8th', pattern: 'D- DU DU DU', bpm: 108 },
  { id: 'pop16', label: '16th Pop', grid: '16th', pattern: 'D--- D-U- --U- D-UD', bpm: 76 },
  { id: 'chuck16', label: '16th Chuck', grid: '16th', pattern: 'D-U- X-U- --U- X-U-', bpm: 82 },
  { id: 'waltz34', label: '3/4 Waltz', grid: '3/4', pattern: 'D- DU DU', bpm: 90 },
  { id: 'ballad68', label: '6/8 Ballad', grid: '6/8', pattern: 'D-U D-U', bpm: 68 }
];

const COMBINED_GROOVE_OPTIONS = [
  { id: 'halfFolk', label: '2-Beat Folk (D- DU)', grid: '2/4', pattern: 'D- DU', beats: 2 },
  { id: 'halfPop', label: '2-Beat Pop (D- D-)', grid: '2/4', pattern: 'D- D-', beats: 2 },
  { id: 'halfDrive', label: '2-Beat Drive (DU DU)', grid: '2/4', pattern: 'DU DU', beats: 2 },
  { id: 'halfChuck', label: '2-Beat Chuck (D- XU)', grid: '2/4', pattern: 'D- XU', beats: 2 },
  { id: 'folk8', label: '8th Folk (D- DU -U DU)', grid: '8th', pattern: 'D- DU -U DU', beats: 4 },
  { id: 'pop8', label: '8th Pop (D- D- DU DU)', grid: '8th', pattern: 'D- D- DU DU', beats: 4 },
  { id: 'rock8', label: '8th Rock (D- DU DU DU)', grid: '8th', pattern: 'D- DU DU DU', beats: 4 },
  { id: 'pop16', label: '16th Pop', grid: '16th', pattern: 'D--- D-U- --U- D-UD', beats: 4 },
  { id: 'chuck16', label: '16th Chuck', grid: '16th', pattern: 'D-U- X-U- --U- X-U-', beats: 4 },
  { id: 'waltz34', label: '3/4 Waltz (D- DU DU)', grid: '3/4', pattern: 'D- DU DU', beats: 3 },
  { id: 'simple34', label: '3/4 Simple (D- D- DU)', grid: '3/4', pattern: 'D- D- DU', beats: 3 }
];

const ROOT_NORMALIZE = {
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

const $ = id => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampBpm(val) {
  return Math.max(40, Math.min(180, Math.round(Number(val) || 80)));
}

function formatTimerClock(sec) {
  const s = Math.max(0, Math.ceil(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function getDisplayKeyRoot(root, qual) {
  if (root === 'C#' && qual === 'major') return 'Db';
  if (root === 'Ab' && qual === 'minor') return 'G#';
  return root;
}

function getActiveKeySymbol(root = pState.keyRoot, qual = pState.keyQual) {
  return getDisplayKeyRoot(root, qual) + (qual === 'minor' ? 'm' : '');
}

function getActiveKeyLabel(root = pState.keyRoot, qual = pState.keyQual) {
  return `${getDisplayKeyRoot(root, qual)} ${qual === 'minor' ? 'Minor' : 'Major'}`;
}

function getPresetsForQual(qual = pState.keyQual) {
  return qual === 'minor' ? MINOR_PROGRESSION_PRESETS : MAJOR_PROGRESSION_PRESETS;
}

function buildPresetChords(preset, keySymbol) {
  const entries = getChordsWithDegreesForKey(keySymbol, { includeDiminished: true });
  const byDegree = new Map(entries.map(e => [e.degree, e.chord]));
  return preset.degrees
    .map(deg => byDegree.get(deg))
    .filter(Boolean);
}

function pickNextChordIdx(currIdx, length, shuffle) {
  if (length <= 1) return 0;
  if (!shuffle) return (currIdx + 1) % length;
  let next = currIdx;
  let guard = 0;
  while (next === currIdx && guard < 12) {
    next = Math.floor(Math.random() * length);
    guard++;
  }
  return next === currIdx ? (currIdx + 1) % length : next;
}

function parseTwoBeatGrooveInfo(pattern) {
  const tokens = String(pattern || '')
    .toUpperCase()
    .replace(/[^DUX\-]/g, '')
    .split('');
  const labels = ['1', '&', '2', '&'];
  const steps = labels.map((_, idx) => {
    const ch = tokens[idx] || '-';
    if (ch === 'D') return { code: 'D', type: 'down' };
    if (ch === 'U') return { code: 'U', type: 'up' };
    if (ch === 'X') return { code: 'X', type: 'mute' };
    return { code: '-', type: 'rest' };
  });
  return {
    grid: '2/4',
    slotsPerBeat: 2,
    totalSlots: 4,
    labels,
    steps
  };
}

function getTwoBeatStrumIconSvg(type) {
  if (type === 'down') {
    return '<svg class="strum-svg" viewBox="0 0 16 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="3" x2="8" y2="16"/><polyline points="4,12 8,17 12,12"/></svg>';
  }
  if (type === 'up') {
    return '<svg class="strum-svg" viewBox="0 0 16 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="17" x2="8" y2="4"/><polyline points="4,8 8,3 12,8"/></svg>';
  }
  if (type === 'mute') {
    return '<svg class="strum-svg" viewBox="0 0 16 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="6" x2="12" y2="14"/><line x1="12" y1="6" x2="4" y2="14"/></svg>';
  }
  return '<svg class="strum-svg" viewBox="0 0 16 20" fill="currentColor"><circle cx="8" cy="10" r="1.8"/></svg>';
}

function renderTwoBeatGrooveHtml(pattern) {
  const info = parseTwoBeatGrooveInfo(pattern);
  const slotsHtml = info.steps.map((step, idx) => {
    const isBeatStart = idx % 2 === 0;
    const isAltBeat = idx >= 2;
    const cls = [
      'strum-slot',
      step.type,
      isAltBeat ? 'alt-beat' : '',
      idx > 0 && isBeatStart ? 'beat-start' : ''
    ].filter(Boolean).join(' ');
    return `
      <div class="${cls}" data-strum-idx="${idx}">
        <span class="strum-icon" aria-hidden="true">${getTwoBeatStrumIconSvg(step.type)}</span>
        <span class="strum-beat${isBeatStart ? ' main-beat' : ''}">${info.labels[idx]}</span>
      </div>
    `;
  }).join('');
  return `<div class="strum-timeline" style="--strum-cols:4">${slotsHtml}</div>`;
}

function getCombinedGroovePlaybackInfo(groove) {
  if (groove.grid === '2/4' || groove.beats === 2) {
    return parseTwoBeatGrooveInfo(groove.pattern);
  }
  return getStrumPlaybackInfo(groove.pattern, groove.grid);
}

const pState = {
  initialized: false,
  drill: 'chords', // 'chords' | 'strum'
  running: false,
  runningDrill: null,

  // Multi-Key Chord Transitions state
  keyRoot: 'G',
  keyQual: 'major', // 'major' | 'minor'
  activePresetId: 'pop4', // preset id or null if customized
  chords: ['G', 'D', 'Em', 'C'],
  drawerOpen: false,
  chordBpm: 80,
  beatsPerChord: 4,
  chordTimerSec: 0, // 0 = Loop, 60 | 120 | 180
  chordClick: true,
  chordCountIn: false,
  chordShuffle: false,
  chordHideDiagram: false,
  chordWithStrum: false,
  combinedGrooveId: 'folk8',
  songGroove: null, // { label, grid, pattern } loaded from Practice Song
  voicingByChord: {}, // { [chordName]: voicingIdx }
  peekCurrent: false,
  peekNext: false,
  peekThen: false,

  // Display vs. Scheduler indexes (3-card queue kept separate to prevent lookahead collision)
  displayCurrIdx: 0,
  displayNextIdx: 1,
  displayThenIdx: 2,
  schedCurrIdx: 0,
  schedNextIdx: 1,
  schedThenIdx: 2,
  schedChordBeat: 0,
  schedSubStep: 0,

  // Strumming Grooves state
  strumGrid: '8th',
  strumPattern: 'D- DU -U DU',
  strumBpm: 85,
  strumTimerSec: 0,
  strumClick: true,
  strumCountIn: false,
  schedStrumSlotIdx: 0,

  // Count-in & Session Timer state
  countInStep: 0,
  countInTotal: 0,
  timerActive: false,
  timerEndMs: 0,
  timerIntervalId: null,
  chimeSuspendTimer: null,
  chordChangesCount: 0,
  hasStartedFirstChord: false,
  lastStrumLabel: '',
  lastStrumStroke: 'rest',

  // Audio & visual scheduler
  audioCtx: null,
  masterGain: null,
  timerId: null,
  nextStepTime: 0,
  visualTimers: new Set(),
  lastActiveDotIdx: -1,
  lastActiveSlotIdx: -1,
  lastCombinedSlotIdx: -1,

  // Callbacks from core.js
  getLeftHanded: () => false,
  onStart: () => {},
  onStateChange: () => {},
  onWakeLockChange: () => {},
  onToast: () => {},
  onOpenChord: () => {}
};

function loadPracticePrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_PRACTICE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);

    if (saved.drill === 'chords' || saved.drill === 'strum') pState.drill = saved.drill;
    if (saved.keyRoot && CHORD_ROOTS.includes(saved.keyRoot)) pState.keyRoot = saved.keyRoot;
    if (saved.keyQual === 'major' || saved.keyQual === 'minor') pState.keyQual = saved.keyQual;

    if (saved.activePresetId === null || typeof saved.activePresetId === 'string') {
      pState.activePresetId = saved.activePresetId;
    }

    if (Array.isArray(saved.chords) && saved.chords.length >= 2) {
      const valid = saved.chords.filter(c => isPlayableChord(c)).slice(0, 8);
      if (valid.length >= 2) pState.chords = valid;
    }

    if (saved.chordBpm) pState.chordBpm = clampBpm(saved.chordBpm);
    if ([2, 3, 4, 8].includes(Number(saved.beatsPerChord))) {
      pState.beatsPerChord = Number(saved.beatsPerChord);
    }
    if ([0, 60, 120, 180].includes(Number(saved.chordTimerSec))) {
      pState.chordTimerSec = Number(saved.chordTimerSec);
    }
    if (typeof saved.chordClick === 'boolean') pState.chordClick = saved.chordClick;
    if (typeof saved.chordCountIn === 'boolean') pState.chordCountIn = saved.chordCountIn;
    if (typeof saved.chordShuffle === 'boolean') pState.chordShuffle = saved.chordShuffle;
    if (typeof saved.chordHideDiagram === 'boolean') pState.chordHideDiagram = saved.chordHideDiagram;
    if (typeof saved.chordWithStrum === 'boolean') pState.chordWithStrum = saved.chordWithStrum;
    if (typeof saved.combinedGrooveId === 'string') pState.combinedGrooveId = saved.combinedGrooveId;
    if (saved.voicingByChord && typeof saved.voicingByChord === 'object') {
      pState.voicingByChord = saved.voicingByChord;
    }

    if (['8th', '16th', '3/4', '6/8'].includes(saved.strumGrid)) pState.strumGrid = saved.strumGrid;
    if (typeof saved.strumPattern === 'string' && saved.strumPattern.trim()) {
      pState.strumPattern = saved.strumPattern.trim();
    }
    if (saved.strumBpm) pState.strumBpm = clampBpm(saved.strumBpm);
    if ([0, 60, 120, 180].includes(Number(saved.strumTimerSec))) {
      pState.strumTimerSec = Number(saved.strumTimerSec);
    }
    if (typeof saved.strumClick === 'boolean') pState.strumClick = saved.strumClick;
    if (typeof saved.strumCountIn === 'boolean') pState.strumCountIn = saved.strumCountIn;
  } catch {}
}

function savePracticePrefs() {
  try {
    localStorage.setItem(STORAGE_PRACTICE_KEY, JSON.stringify({
      drill: pState.drill,
      keyRoot: pState.keyRoot,
      keyQual: pState.keyQual,
      activePresetId: pState.activePresetId,
      chords: pState.chords,
      chordBpm: pState.chordBpm,
      beatsPerChord: pState.beatsPerChord,
      chordTimerSec: pState.chordTimerSec,
      chordClick: pState.chordClick,
      chordCountIn: pState.chordCountIn,
      chordShuffle: pState.chordShuffle,
      chordHideDiagram: pState.chordHideDiagram,
      chordWithStrum: pState.chordWithStrum,
      combinedGrooveId: pState.combinedGrooveId,
      voicingByChord: pState.voicingByChord,
      strumGrid: pState.strumGrid,
      strumPattern: pState.strumPattern,
      strumBpm: pState.strumBpm,
      strumTimerSec: pState.strumTimerSec,
      strumClick: pState.strumClick,
      strumCountIn: pState.strumCountIn
    }));
  } catch {}
}

function clearVisualTimers() {
  for (const t of pState.visualTimers) clearTimeout(t);
  pState.visualTimers.clear();
}

function clearChimeSuspendTimer() {
  if (pState.chimeSuspendTimer) {
    clearTimeout(pState.chimeSuspendTimer);
    pState.chimeSuspendTimer = null;
  }
}

function stopSessionTimer() {
  pState.timerActive = false;
  pState.timerEndMs = 0;
  if (pState.timerIntervalId) {
    clearInterval(pState.timerIntervalId);
    pState.timerIntervalId = null;
  }
}

function releaseMasterGain() {
  if (!pState.masterGain) return;
  try {
    if (pState.audioCtx) {
      pState.masterGain.gain.setValueAtTime(0, pState.audioCtx.currentTime);
    }
    pState.masterGain.disconnect();
  } catch {}
  pState.masterGain = null;
}

function createMasterGain() {
  if (!pState.audioCtx) return null;
  releaseMasterGain();
  const gain = pState.audioCtx.createGain();
  gain.gain.setValueAtTime(1, pState.audioCtx.currentTime);
  gain.connect(pState.audioCtx.destination);
  pState.masterGain = gain;
  return gain;
}

function setChordReadout(text = '', isAccent = false) {
  const el = $('practiceChordReadout');
  if (!el) return;
  if (!text) {
    el.textContent = '';
    el.classList.add('hidden');
    el.classList.remove('is-countin');
    return;
  }
  el.textContent = text;
  el.classList.remove('hidden');
  el.classList.toggle('is-countin', isAccent);
}

function setStrumReadout(text, isAccent = false) {
  const el = $('practiceStrumBeatReadout');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-countin', isAccent);
}

function getCombinedGrooveList() {
  const targetBeats = pState.beatsPerChord === 2 ? 2 : (pState.beatsPerChord === 3 ? 3 : 4);
  const list = COMBINED_GROOVE_OPTIONS.filter(g => g.beats === targetBeats);
  if (pState.songGroove && targetBeats !== 2) {
    const songMatches3 = pState.songGroove.grid === '3/4';
    if ((targetBeats === 3 && songMatches3) || (targetBeats === 4 && !songMatches3 && pState.songGroove.grid !== '6/8')) {
      return [{ id: 'song', ...pState.songGroove, beats: targetBeats }, ...list];
    }
  }
  return list;
}

function getActiveCombinedGroove() {
  const list = getCombinedGrooveList();
  const found = list.find(g => g.id === pState.combinedGrooveId);
  if (found) return found;
  const fallback = list[0] || COMBINED_GROOVE_OPTIONS[0];
  pState.combinedGrooveId = fallback.id;
  return fallback;
}

function renderKeyBar() {
  const select = $('practiceKeyRootSelect');
  if (select) {
    const isMinor = pState.keyQual === 'minor';
    for (const opt of select.options) {
      if (opt.value === 'C#') opt.textContent = isMinor ? 'C#' : 'Db';
      else if (opt.value === 'Ab') opt.textContent = isMinor ? 'G#' : 'Ab';
    }
    select.value = pState.keyRoot;
  }

  $('btnPracticeKeyMaj')?.classList.toggle('active', pState.keyQual === 'major');
  $('btnPracticeKeyMaj')?.setAttribute('aria-pressed', String(pState.keyQual === 'major'));
  $('btnPracticeKeyMin')?.classList.toggle('active', pState.keyQual === 'minor');
  $('btnPracticeKeyMin')?.setAttribute('aria-pressed', String(pState.keyQual === 'minor'));
}

function renderChordPresets() {
  const row = $('practiceChordPresets');
  if (!row) return;
  const presets = getPresetsForQual(pState.keyQual);
  const keySym = getActiveKeySymbol();
  const curSig = pState.chords.join(',');

  row.innerHTML = presets.map(p => {
    const expected = buildPresetChords(p, keySym).join(',');
    const active = pState.activePresetId === p.id && curSig === expected ? ' active' : '';
    return `<button type="button" class="chip-btn${active}" data-chord-preset="${p.id}">${escapeHtml(p.label)}</button>`;
  }).join('');
}

function renderDiatonicDrawer() {
  const drawer = $('practiceChordDrawer');
  const editBtn = $('btnPracticeEditSeq');
  if (drawer) drawer.classList.toggle('hidden', !pState.drawerOpen);
  if (editBtn) {
    editBtn.textContent = pState.drawerOpen ? 'Done' : '+ Chords';
    editBtn.classList.toggle('active', pState.drawerOpen);
    editBtn.setAttribute('aria-expanded', String(pState.drawerOpen));
  }

  const labelEl = $('practiceDrawerKeyName');
  if (labelEl) labelEl.textContent = getActiveKeyLabel();

  const row = $('practiceDiatonicChips');
  if (!row) return;
  const keySym = getActiveKeySymbol();
  const entries = getChordsWithDegreesForKey(keySym, { includeDiminished: true });
  row.innerHTML = entries.map(item => `
    <button type="button" class="practice-diatonic-chip" data-add-diatonic="${escapeHtml(item.chord)}" title="Add ${escapeHtml(item.chord)} (${escapeHtml(item.degree)})">
      <span class="practice-diatonic-name">${escapeHtml(item.chord)}</span>
      <span class="practice-diatonic-deg">${escapeHtml(item.degree)}</span>
    </button>
  `).join('');
}

function renderChordSequence() {
  const row = $('practiceChordSeq');
  if (!row) return;
  const canRemove = pState.chords.length > 2;
  const inCountIn = pState.running && pState.runningDrill === 'chords' && pState.countInStep < pState.countInTotal;
  row.innerHTML = pState.chords.map((c, idx) => {
    const isCurrent = pState.running && pState.runningDrill === 'chords' && !inCountIn && idx === pState.displayCurrIdx;
    const removeTag = canRemove ? ' <span class="practice-seq-x" aria-hidden="true">✕</span>' : '';
    return `<button type="button" class="practice-seq-chip${isCurrent ? ' active' : ''}" data-remove-chord-idx="${idx}" title="${canRemove ? 'Tap to remove chord' : 'Minimum 2 chords'}">${escapeHtml(c)}${removeTag}</button>`;
  }).join('');
}

function renderChordBeatDots() {
  const row = $('practiceChordBeatsRow');
  if (!row) return;
  const dots = [];
  for (let i = 0; i < pState.beatsPerChord; i++) {
    dots.push(`<span class="metro-beat-dot${i === 0 ? ' accent-beat' : ''}" data-pbeat="${i}"></span>`);
  }
  row.innerHTML = dots.join('');
  pState.lastActiveDotIdx = -1;
}

function clearChordBeatDots() {
  const row = $('practiceChordBeatsRow');
  if (!row) return;
  Array.from(row.children).forEach(d => d.classList.remove('active'));
  pState.lastActiveDotIdx = -1;
}

function flashChordBeatDot(beatIdx) {
  if (document.hidden) return;
  const row = $('practiceChordBeatsRow');
  if (!row) return;
  const dots = row.children;
  if (pState.lastActiveDotIdx >= 0 && dots[pState.lastActiveDotIdx]) {
    dots[pState.lastActiveDotIdx].classList.remove('active');
  }
  if (dots[beatIdx]) {
    dots[beatIdx].classList.add('active');
    pState.lastActiveDotIdx = beatIdx;
  }
}

function renderCombinedStrumSection() {
  const wrap = $('practiceCombinedStrumWrap');
  const select = $('practiceCombinedStrumSelect');
  const gridBox = $('practiceCombinedStrumGrid');
  const label = $('practiceCombinedStrumLabel');
  if (!wrap) return;

  wrap.classList.toggle('hidden', !pState.chordWithStrum);
  if (!pState.chordWithStrum) {
    if (gridBox) gridBox.innerHTML = '';
    pState.lastCombinedSlotIdx = -1;
    return;
  }

  const list = getCombinedGrooveList();
  const active = getActiveCombinedGroove();
  if (select) {
    select.innerHTML = list.map(g => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.label)}</option>`).join('');
    select.value = active.id;
  }
  if (label) {
    if (active.grid === '2/4' || active.beats === 2) label.textContent = '2-Beat Groove';
    else if (active.grid === '3/4') label.textContent = '3/4 Groove';
    else if (active.grid === '16th') label.textContent = '16th Groove';
    else label.textContent = '8th Groove';
  }
  if (gridBox) {
    gridBox.innerHTML = (active.grid === '2/4' || active.beats === 2)
      ? renderTwoBeatGrooveHtml(active.pattern)
      : renderStrummingHtml(active.pattern, active.grid);
    pState.lastCombinedSlotIdx = -1;
  }
}

function clearCombinedStrumPlayhead() {
  const grid = $('practiceCombinedStrumGrid');
  if (grid) {
    grid.querySelectorAll('.playhead-active').forEach(el => el.classList.remove('playhead-active'));
  }
  pState.lastCombinedSlotIdx = -1;
}

function flashCombinedStrumSlot(slotIdx) {
  if (document.hidden || !pState.chordWithStrum) return;
  const grid = $('practiceCombinedStrumGrid');
  if (!grid) return;
  const slots = grid.querySelectorAll('[data-strum-idx]');
  if (pState.lastCombinedSlotIdx >= 0 && slots[pState.lastCombinedSlotIdx]) {
    slots[pState.lastCombinedSlotIdx].classList.remove('playhead-active');
  }
  if (slots[slotIdx]) {
    slots[slotIdx].classList.add('playhead-active');
    pState.lastCombinedSlotIdx = slotIdx;
  }
}

function getVoicingIndexForChord(chordName, totalPositions) {
  if (totalPositions <= 1) return 0;
  const raw = Number(pState.voicingByChord[chordName]) || 0;
  return ((raw % totalPositions) + totalPositions) % totalPositions;
}

function renderStagePreviewCard({ titleEl, boxEl, chordName, hidden, leftHanded, compact, width, height }) {
  const info = getChordPositions(chordName);
  const positions = info.positions;
  const vIdx = getVoicingIndexForChord(chordName, positions.length);

  if (titleEl) titleEl.textContent = chordName;
  if (boxEl) {
    boxEl.dataset.chord = chordName;
    if (hidden) {
      boxEl.title = 'Tap to peek at chord diagram';
      boxEl.innerHTML = '<div class="practice-hidden-placeholder"><span class="practice-hidden-icon" aria-hidden="true">👁</span><span class="practice-hidden-text">Tap to peek</span></div>';
    } else {
      boxEl.title = pState.chordHideDiagram ? 'Tap to hide diagram' : 'Tap to view all voicings';
      boxEl.innerHTML = positions.length
        ? renderChordSvg(positions[vIdx], { compact, leftHanded, width, height })
        : renderUnknownChordSvg(chordName, { compact, width, height });
    }
  }
  return { positions, vIdx };
}

function renderChordStage() {
  const list = pState.chords;
  if (!list.length) return;

  const currIdx = ((pState.displayCurrIdx % list.length) + list.length) % list.length;
  const nextIdx = list.length > 1
    ? (((pState.displayNextIdx % list.length) + list.length) % list.length)
    : 0;
  const thenIdx = list.length > 1
    ? (((pState.displayThenIdx % list.length) + list.length) % list.length)
    : 0;

  pState.displayCurrIdx = currIdx;
  pState.displayNextIdx = nextIdx;
  pState.displayThenIdx = thenIdx;

  const currName = list[currIdx];
  const nextName = list[nextIdx];
  const thenName = list[thenIdx];
  const leftHanded = Boolean(pState.getLeftHanded());

  const hideCurr = pState.chordHideDiagram && !pState.peekCurrent;
  const { positions: currPositions, vIdx: currVIdx } = renderStagePreviewCard({
    titleEl: $('practiceCurrChordName'),
    boxEl: $('practiceCurrChordSvg'),
    chordName: currName,
    hidden: hideCurr,
    leftHanded,
    compact: false,
    width: 146,
    height: 162
  });

  const voicingNav = $('practiceCurrVoicingNav');
  const voicingCounter = $('practiceVoicingCounter');
  const btnPrev = $('btnPracticeVoicingPrev');
  const btnNext = $('btnPracticeVoicingNext');

  if (voicingNav) {
    voicingNav.classList.toggle('hidden', hideCurr || currPositions.length === 0);
  }
  if (voicingCounter) {
    voicingCounter.textContent = currPositions.length ? `${currVIdx + 1}/${currPositions.length}` : '0/0';
  }
  if (btnPrev) btnPrev.disabled = currPositions.length <= 1;
  if (btnNext) btnNext.disabled = currPositions.length <= 1;

  renderStagePreviewCard({
    titleEl: $('practiceNextChordName'),
    boxEl: $('practiceNextChordSvg'),
    chordName: nextName,
    hidden: pState.chordHideDiagram && !pState.peekNext,
    leftHanded,
    compact: true,
    width: 96,
    height: 106
  });

  renderStagePreviewCard({
    titleEl: $('practiceThenChordName'),
    boxEl: $('practiceThenChordSvg'),
    chordName: thenName,
    hidden: pState.chordHideDiagram && !pState.peekThen,
    leftHanded,
    compact: true,
    width: 96,
    height: 106
  });

  renderChordSequence();
}

function renderStrumPresets() {
  const row = $('practiceStrumPresets');
  if (!row) return;
  row.innerHTML = STRUM_PRESETS.map(p => {
    const active = p.grid === pState.strumGrid && p.pattern === pState.strumPattern ? ' active' : '';
    return `<button type="button" class="chip-btn${active}" data-strum-preset="${p.id}">${escapeHtml(p.label)}</button>`;
  }).join('');
}

function renderStrumGrid() {
  const box = $('practiceStrumGrid');
  if (!box) return;
  box.innerHTML = renderPracticeStrumGridHtml(pState.strumPattern, pState.strumGrid);
  pState.lastActiveSlotIdx = -1;
}

function clearStrumPlayhead() {
  const grid = $('practiceStrumGrid');
  if (grid) {
    grid.querySelectorAll('.playhead-active').forEach(el => el.classList.remove('playhead-active'));
  }
  pState.lastActiveSlotIdx = -1;
}

function getTimerPrefix() {
  if (!pState.timerActive) return '';
  const remSec = Math.max(0, (pState.timerEndMs - Date.now()) / 1000);
  return `⏱ ${formatTimerClock(remSec)}`;
}

function updateLiveTimerReadout() {
  if (!pState.running || !pState.timerActive) return;
  const remSec = (pState.timerEndMs - Date.now()) / 1000;
  if (remSec <= 0) {
    finishTimedPractice();
    return;
  }

  if (pState.runningDrill === 'chords') {
    const changes = pState.chordChangesCount;
    setChordReadout(`${getTimerPrefix()} • ${changes} change${changes === 1 ? '' : 's'}`, false);
  } else if (pState.runningDrill === 'strum') {
    const strokeLabels = { down: 'Down ↓', up: 'Up ↑', mute: 'Mute ✕', rest: 'Rest ·' };
    const beatPart = pState.lastStrumLabel
      ? `Beat ${pState.lastStrumLabel} • ${strokeLabels[pState.lastStrumStroke] || 'Rest ·'}`
      : 'Groove active';
    setStrumReadout(`${getTimerPrefix()} • ${beatPart}`, false);
  }
}

function flashStrumSlot(slotIdx, label, strokeType) {
  if (document.hidden) return;
  const box = $('practiceStrumGrid');
  if (!box) return;
  const slots = box.querySelectorAll('[data-strum-idx]');
  if (pState.lastActiveSlotIdx >= 0 && slots[pState.lastActiveSlotIdx]) {
    slots[pState.lastActiveSlotIdx].classList.remove('playhead-active');
  }
  if (slots[slotIdx]) {
    slots[slotIdx].classList.add('playhead-active');
    pState.lastActiveSlotIdx = slotIdx;
  }

  pState.lastStrumLabel = label;
  pState.lastStrumStroke = strokeType;
  const strokeLabels = { down: 'Down ↓', up: 'Up ↑', mute: 'Mute ✕', rest: 'Rest ·' };
  const prefix = pState.timerActive ? `${getTimerPrefix()} • ` : '';
  setStrumReadout(`${prefix}Beat ${label} • ${strokeLabels[strokeType] || 'Rest ·'}`, false);
}

function syncDrillTabsUI() {
  const isChords = pState.drill === 'chords';
  $('practiceDrillTabs')?.querySelectorAll('[data-practice-drill]').forEach(btn => {
    const active = btn.dataset.practiceDrill === pState.drill;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  $('practiceChordPanel')?.classList.toggle('hidden', !isChords);
  $('practiceStrumPanel')?.classList.toggle('hidden', isChords);
}

function syncPillButton(id, active) {
  const el = $(id);
  if (!el) return;
  el.classList.toggle('active', Boolean(active));
  el.setAttribute('aria-pressed', String(Boolean(active)));
}

function syncControlsUI() {
  if ($('practiceChordBpmVal')) $('practiceChordBpmVal').textContent = String(pState.chordBpm);
  if ($('practiceChordBpmSlider')) $('practiceChordBpmSlider').value = String(pState.chordBpm);
  if ($('practiceBeatsPerChord')) $('practiceBeatsPerChord').value = String(pState.beatsPerChord);
  if ($('practiceChordTimerSelect')) $('practiceChordTimerSelect').value = String(pState.chordTimerSec);

  syncPillButton('btnPracticeChordClick', pState.chordClick);
  syncPillButton('btnPracticeChordCountIn', pState.chordCountIn);
  syncPillButton('btnPracticeChordShuffle', pState.chordShuffle);
  syncPillButton('btnPracticeChordHide', pState.chordHideDiagram);
  syncPillButton('btnPracticeChordStrum', pState.chordWithStrum);

  if ($('practiceStrumBpmVal')) $('practiceStrumBpmVal').textContent = String(pState.strumBpm);
  if ($('practiceStrumBpmSlider')) $('practiceStrumBpmSlider').value = String(pState.strumBpm);
  if ($('practiceStrumGridSelect')) $('practiceStrumGridSelect').value = pState.strumGrid;
  if ($('practiceStrumTimerSelect')) $('practiceStrumTimerSelect').value = String(pState.strumTimerSec);
  $('practiceStrumBpmUnit')?.classList.toggle('hidden', pState.strumGrid !== '6/8');

  syncPillButton('btnPracticeStrumClick', pState.strumClick);
  syncPillButton('btnPracticeStrumCountIn', pState.strumCountIn);

  updateToggleButtonsUI();
}

function updateToggleButtonsUI(preserveReadout = false) {
  const chordBtn = $('btnPracticeChordToggle');
  if (chordBtn) {
    const active = pState.running && pState.runningDrill === 'chords';
    chordBtn.textContent = active ? '⏸ Stop' : '▶ Start';
    chordBtn.classList.toggle('active', active);
  }

  const strumBtn = $('btnPracticeStrumToggle');
  if (strumBtn) {
    const active = pState.running && pState.runningDrill === 'strum';
    strumBtn.textContent = active ? '⏸ Stop' : '▶ Start';
    strumBtn.classList.toggle('active', active);
  }

  if (!pState.running && !preserveReadout) {
    setChordReadout('', false);
    setStrumReadout('Tap any beat slot to customize • Press Start', false);
  }
}

function scheduleTone(time, { freq = 880, peak = 0.55, duration = 0.04, type = 'sine' } = {}) {
  const ctx = pState.audioCtx;
  const dest = pState.masterGain;
  if (!ctx || !dest) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, time);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.55, time + duration);

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(Math.max(0.01, peak), time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  osc.connect(gain).connect(dest);
  osc.start(time);
  osc.stop(time + duration + 0.008);
}

function playCompletionChime(clickEnabled) {
  clearChimeSuspendTimer();
  const ctx = pState.audioCtx;
  if (!ctx) return;

  if (!clickEnabled) {
    if (ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
    return;
  }

  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime + 0.02;
    const notes = [880, 1174.66];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + i * 0.11;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.38, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    });

    // Suspend AudioContext cleanly once the completion chime finishes ringing
    pState.chimeSuspendTimer = setTimeout(() => {
      pState.chimeSuspendTimer = null;
      if (!pState.running && pState.audioCtx && pState.audioCtx.state === 'running') {
        pState.audioCtx.suspend().catch(() => {});
      }
    }, 420);
  } catch {}
}

function beginSessionTimerIfConfigured(drill) {
  const durationSec = drill === 'chords' ? pState.chordTimerSec : pState.strumTimerSec;
  if (!durationSec || pState.timerActive) return;
  pState.timerActive = true;
  pState.timerEndMs = Date.now() + durationSec * 1000;
  pState.timerIntervalId = setInterval(updateLiveTimerReadout, 250);
  updateLiveTimerReadout();
}

function finishTimedPractice() {
  const drill = pState.runningDrill;
  const durationSec = drill === 'chords' ? pState.chordTimerSec : pState.strumTimerSec;
  const changes = pState.chordChangesCount;
  const clickEnabled = drill === 'chords' ? pState.chordClick : pState.strumClick;

  stopPractice({ preserveReadout: true, suspendAudio: false });
  playCompletionChime(clickEnabled);

  const clockStr = formatTimerClock(durationSec);
  if (drill === 'chords') {
    const msg = `✓ Done! ${changes} chord change${changes === 1 ? '' : 's'} in ${clockStr}`;
    setChordReadout(msg, true);
    pState.onToast(msg);
  } else if (drill === 'strum') {
    const msg = `✓ Done! ${clockStr} strumming session complete`;
    setStrumReadout(msg, true);
    pState.onToast(msg);
  }
}

function scheduleCountInBeat(time, stepNum, totalSteps, drill) {
  const ctx = pState.audioCtx;
  if (!ctx) return;

  const clickEnabled = drill === 'chords' ? pState.chordClick : pState.strumClick;
  if (clickEnabled) {
    const isFirst = stepNum === 1;
    const is68Mid = drill === 'strum' && pState.strumGrid === '6/8' && stepNum === 4;
    scheduleTone(time, {
      freq: isFirst ? 1560 : (is68Mid ? 1240 : 1040),
      peak: isFirst ? 0.72 : 0.52,
      duration: 0.036,
      type: 'triangle'
    });
  }

  const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
  const tId = setTimeout(() => {
    pState.visualTimers.delete(tId);
    if (!pState.running || pState.runningDrill !== drill) return;

    if (drill === 'chords') {
      const firstChord = pState.chords[0] || '';
      setChordReadout(`Count-In: ${stepNum} / ${totalSteps} • Ready: ${firstChord}`, true);
      flashChordBeatDot((stepNum - 1) % pState.beatsPerChord);
      clearCombinedStrumPlayhead();
    } else {
      clearStrumPlayhead();
      setStrumReadout(`Count-In: ${stepNum} / ${totalSteps} • Get Ready`, true);
    }
  }, delayMs);
  pState.visualTimers.add(tId);
}

function scheduleChordStep(time, currIdx, nextIdx, thenIdx, beatIdx, subStep, strumSlotIdx, strumStrokeType) {
  const ctx = pState.audioCtx;
  if (!ctx) return;

  const isMainBeat = subStep === 0;
  if (pState.chordClick) {
    if (isMainBeat) {
      const isAccent = beatIdx === 0;
      scheduleTone(time, {
        freq: isAccent ? 1320 : 880,
        peak: isAccent ? 0.72 : 0.48,
        duration: isAccent ? 0.048 : 0.036,
        type: isAccent ? 'triangle' : 'sine'
      });
    } else if (strumStrokeType && strumStrokeType !== 'rest') {
      scheduleTone(time, {
        freq: 620,
        peak: 0.22,
        duration: 0.022,
        type: 'sine'
      });
    }
  }

  const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
  const tId = setTimeout(() => {
    pState.visualTimers.delete(tId);
    if (!pState.running || pState.runningDrill !== 'chords') return;

    beginSessionTimerIfConfigured('chords');

    if (isMainBeat) {
      if (beatIdx === 0) {
        if (pState.hasStartedFirstChord) {
          pState.chordChangesCount++;
        } else {
          pState.hasStartedFirstChord = true;
        }
        pState.displayCurrIdx = currIdx;
        pState.displayNextIdx = nextIdx;
        pState.displayThenIdx = thenIdx;
        pState.peekCurrent = false;
        pState.peekNext = false;
        pState.peekThen = false;
        renderChordStage();
      }
      flashChordBeatDot(beatIdx);
      if (pState.timerActive) {
        updateLiveTimerReadout();
      } else {
        setChordReadout('', false);
      }
    }

    if (strumSlotIdx >= 0) {
      flashCombinedStrumSlot(strumSlotIdx);
    }
  }, delayMs);
  pState.visualTimers.add(tId);
}

function scheduleStrumStep(time, slotIdx, info) {
  const ctx = pState.audioCtx;
  if (!ctx) return;

  const step = info.steps[slotIdx];
  const label = info.labels[slotIdx] || String(slotIdx + 1);
  const isMainBeat = slotIdx % info.slotsPerBeat === 0;
  const isBeat1 = slotIdx === 0;
  const is68Beat4 = info.grid === '6/8' && slotIdx === 3;

  if (pState.strumClick) {
    if (isBeat1) {
      scheduleTone(time, { freq: 1320, peak: 0.7, duration: 0.046, type: 'triangle' });
    } else if (is68Beat4) {
      scheduleTone(time, { freq: 1080, peak: 0.58, duration: 0.04, type: 'triangle' });
    } else if (isMainBeat) {
      scheduleTone(time, { freq: 880, peak: 0.46, duration: 0.035, type: 'sine' });
    } else if (step && step.type !== 'rest') {
      scheduleTone(time, { freq: 620, peak: 0.24, duration: 0.024, type: 'sine' });
    }
  }

  const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
  const tId = setTimeout(() => {
    pState.visualTimers.delete(tId);
    if (!pState.running || pState.runningDrill !== 'strum') return;
    beginSessionTimerIfConfigured('strum');
    flashStrumSlot(slotIdx, label, step ? step.type : 'rest');
  }, delayMs);
  pState.visualTimers.add(tId);
}

function schedulerTick() {
  if (!pState.running || !pState.audioCtx) return;

  const now = pState.audioCtx.currentTime;
  const lookaheadSec = 0.1;

  if (pState.nextStepTime < now - 0.15) {
    pState.nextStepTime = now + 0.04;
  }

  let scheduled = 0;
  if (pState.runningDrill === 'chords') {
    const grooveInfo = pState.chordWithStrum
      ? getCombinedGroovePlaybackInfo(getActiveCombinedGroove())
      : null;
    const slotsPerBeat = grooveInfo ? grooveInfo.slotsPerBeat : 1;
    const subStepDur = (60.0 / pState.chordBpm) / slotsPerBeat;

    while (pState.nextStepTime < now + lookaheadSec && scheduled < 8) {
      if (pState.countInStep < pState.countInTotal) {
        pState.countInStep++;
        scheduleCountInBeat(pState.nextStepTime, pState.countInStep, pState.countInTotal, 'chords');
        pState.nextStepTime += 60.0 / pState.chordBpm;
      } else {
        const strumSlotIdx = grooveInfo
          ? (pState.schedChordBeat * slotsPerBeat + pState.schedSubStep) % grooveInfo.totalSlots
          : -1;
        const strokeType = grooveInfo && grooveInfo.steps[strumSlotIdx]
          ? grooveInfo.steps[strumSlotIdx].type
          : null;

        scheduleChordStep(
          pState.nextStepTime,
          pState.schedCurrIdx,
          pState.schedNextIdx,
          pState.schedThenIdx,
          pState.schedChordBeat,
          pState.schedSubStep,
          strumSlotIdx,
          strokeType
        );

        pState.nextStepTime += subStepDur;
        pState.schedSubStep++;
        if (pState.schedSubStep >= slotsPerBeat) {
          pState.schedSubStep = 0;
          pState.schedChordBeat++;
          if (pState.schedChordBeat >= pState.beatsPerChord) {
            pState.schedChordBeat = 0;
            const len = Math.max(1, pState.chords.length);
            pState.schedCurrIdx = pState.schedNextIdx % len;
            pState.schedNextIdx = pState.schedThenIdx % len;
            pState.schedThenIdx = pickNextChordIdx(pState.schedNextIdx, len, pState.chordShuffle);
          }
        }
      }
      scheduled++;
    }
  } else if (pState.runningDrill === 'strum') {
    const info = getStrumPlaybackInfo(pState.strumPattern, pState.strumGrid);
    const stepDur = (60.0 / pState.strumBpm) / info.slotsPerBeat;
    const countInDur = info.grid === '6/8' ? stepDur : (60.0 / pState.strumBpm);

    while (pState.nextStepTime < now + lookaheadSec && scheduled < 8) {
      if (pState.countInStep < pState.countInTotal) {
        pState.countInStep++;
        scheduleCountInBeat(pState.nextStepTime, pState.countInStep, pState.countInTotal, 'strum');
        pState.nextStepTime += countInDur;
      } else {
        const idx = pState.schedStrumSlotIdx % info.totalSlots;
        scheduleStrumStep(pState.nextStepTime, idx, info);
        pState.nextStepTime += stepDur;
        pState.schedStrumSlotIdx = (idx + 1) % info.totalSlots;
      }
      scheduled++;
    }
  }
}

function resetChordOrderState() {
  const len = Math.max(1, pState.chords.length);
  pState.displayCurrIdx = 0;
  pState.displayNextIdx = pickNextChordIdx(0, len, pState.chordShuffle);
  pState.displayThenIdx = pickNextChordIdx(pState.displayNextIdx, len, pState.chordShuffle);
  pState.schedCurrIdx = pState.displayCurrIdx;
  pState.schedNextIdx = pState.displayNextIdx;
  pState.schedThenIdx = pState.displayThenIdx;
  pState.schedChordBeat = 0;
  pState.schedSubStep = 0;
  pState.peekCurrent = false;
  pState.peekNext = false;
  pState.peekThen = false;
}

function resyncActiveDrill(drill) {
  if (!pState.running || pState.runningDrill !== drill || !pState.audioCtx) return;

  clearVisualTimers();
  createMasterGain();
  pState.countInStep = 0;
  pState.countInTotal = 0;
  pState.nextStepTime = pState.audioCtx.currentTime + 0.05;

  if (drill === 'chords') {
    resetChordOrderState();
    pState.hasStartedFirstChord = false;
    clearChordBeatDots();
    clearCombinedStrumPlayhead();
    if (!pState.timerActive) setChordReadout('', false);
    renderChordStage();
  } else {
    pState.schedStrumSlotIdx = 0;
    clearStrumPlayhead();
  }

  schedulerTick();
}

function getCountInBeats(drill) {
  if (drill === 'chords') {
    if (!pState.chordCountIn) return 0;
    return pState.beatsPerChord === 3 ? 3 : 4;
  }
  if (!pState.strumCountIn) return 0;
  if (pState.strumGrid === '3/4') return 3;
  if (pState.strumGrid === '6/8') return 6;
  return 4;
}

function startPractice(drill) {
  clearChimeSuspendTimer();
  if (pState.running) stopPractice();

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return false;

  pState.onStart();

  if (!pState.audioCtx) {
    pState.audioCtx = new AudioCtx();
  }
  if (pState.audioCtx.state === 'suspended') {
    pState.audioCtx.resume().catch(() => {});
  }

  createMasterGain();
  stopSessionTimer();

  pState.running = true;
  pState.runningDrill = drill;
  pState.countInStep = 0;
  pState.countInTotal = getCountInBeats(drill);
  pState.chordChangesCount = 0;
  pState.hasStartedFirstChord = false;
  pState.lastStrumLabel = '';
  pState.nextStepTime = pState.audioCtx.currentTime + 0.04;

  if (drill === 'chords') {
    resetChordOrderState();
    clearChordBeatDots();
    clearCombinedStrumPlayhead();
    renderChordStage();
  } else {
    pState.schedStrumSlotIdx = 0;
    clearStrumPlayhead();
  }

  updateToggleButtonsUI();
  pState.onWakeLockChange(true);
  pState.onStateChange({ running: true, drill });
  schedulerTick();
  pState.timerId = setInterval(schedulerTick, 25);
  return true;
}

export function stopPractice(options = {}) {
  const { preserveReadout = false, suspendAudio = true } = options;
  clearChimeSuspendTimer();
  if (!pState.running) return;
  pState.running = false;
  pState.runningDrill = null;
  pState.countInStep = 0;
  pState.countInTotal = 0;

  if (pState.timerId) {
    clearInterval(pState.timerId);
    pState.timerId = null;
  }
  stopSessionTimer();
  clearVisualTimers();
  releaseMasterGain();
  clearChordBeatDots();
  clearStrumPlayhead();
  clearCombinedStrumPlayhead();

  if (suspendAudio && pState.audioCtx && pState.audioCtx.state === 'running') {
    pState.audioCtx.suspend().catch(() => {});
  }

  renderChordSequence();
  updateToggleButtonsUI(preserveReadout);
  pState.onWakeLockChange(false);
  pState.onStateChange({ running: false, drill: null });
}

export function isPracticeRunning() {
  return pState.running;
}

function inferKeyFromFirstChord(chordName) {
  const m = String(chordName || '').trim().match(/^([A-G][#b]?)(.*?)(?:\/[A-G][#b]?)?$/);
  if (!m) return null;
  const root = ROOT_NORMALIZE[m[1]];
  if (!root) return null;
  const suf = (m[2] || '').trim().toLowerCase();
  const isMinor = (suf.startsWith('m') || suf.startsWith('-')) && !suf.startsWith('maj');
  return { root, qual: isMinor ? 'minor' : 'major' };
}

export function loadSongIntoPractice({
  chords = [],
  strumming = '',
  strumGrid = 'auto',
  timeSig = '4/4',
  bpm = null
} = {}) {
  stopPractice();

  let loadedChords = false;
  let loadedStrum = false;

  const uniqueChords = [];
  const seen = new Set();
  for (const raw of chords) {
    const c = String(raw || '').trim();
    if (!c || seen.has(c) || !isPlayableChord(c)) continue;
    seen.add(c);
    uniqueChords.push(c);
    if (uniqueChords.length >= 8) break;
  }

  if (uniqueChords.length >= 2) {
    pState.chords = uniqueChords;
    pState.activePresetId = null;
    const guessed = inferKeyFromFirstChord(uniqueChords[0]);
    if (guessed) {
      pState.keyRoot = guessed.root;
      pState.keyQual = guessed.qual;
    }
    if (timeSig === '3/4') {
      pState.beatsPerChord = 3;
    } else if (timeSig === '2/4') {
      pState.beatsPerChord = 2;
    } else if (pState.beatsPerChord === 3 || pState.beatsPerChord === 2) {
      pState.beatsPerChord = 4;
    }
    resetChordOrderState();
    if (Number.isFinite(Number(bpm)) && Number(bpm) > 0) {
      pState.chordBpm = clampBpm(bpm);
    }
    loadedChords = true;
  }

  const rawStrum = String(strumming || '').trim();
  if (rawStrum) {
    const resolved = resolveStrumGrid(strumGrid, timeSig);
    const parsedCodes = parseStrumSteps(rawStrum, resolved, false, timeSig);
    if (parsedCodes && parsedCodes.some(c => c !== '-')) {
      const targetGrid = ['8th', '16th', '3/4', '6/8'].includes(resolved)
        ? resolved
        : (parsedCodes.length > 8 ? '16th' : '8th');
      const normalizedCodes = parseStrumSteps(rawStrum, targetGrid, false, timeSig);
      const serialized = serializeStrumSteps(normalizedCodes, targetGrid, null, timeSig);
      if (serialized) {
        pState.strumGrid = targetGrid;
        pState.strumPattern = serialized;
        pState.schedStrumSlotIdx = 0;
        if (targetGrid !== '6/8') {
          pState.songGroove = {
            label: `Song Groove (${serialized})`,
            grid: targetGrid,
            pattern: serialized
          };
          pState.combinedGrooveId = 'song';
        }
        if (Number.isFinite(Number(bpm)) && Number(bpm) > 0) {
          pState.strumBpm = clampBpm(bpm);
        }
        loadedStrum = true;
      }
    }
  }

  if (loadedChords) {
    pState.drill = 'chords';
  } else if (loadedStrum) {
    pState.drill = 'strum';
  }

  savePracticePrefs();
  refreshPracticeView();
  return { loadedChords, loadedStrum, drill: pState.drill };
}

function applyProgressionPreset(presetId, { keepBpm = false } = {}) {
  const presets = getPresetsForQual(pState.keyQual);
  const preset = presets.find(p => p.id === presetId) || presets[0];
  if (!preset) return;

  const built = buildPresetChords(preset, getActiveKeySymbol());
  if (built.length < 2) return;

  pState.activePresetId = preset.id;
  pState.chords = built;
  if (!keepBpm) pState.chordBpm = preset.bpm;
  resetChordOrderState();
  savePracticePrefs();
  syncControlsUI();
  renderChordPresets();
  renderChordStage();
  resyncActiveDrill('chords');
}

function transposePracticeSequence(semitones) {
  if (!semitones) return;

  const curKeySym = getActiveKeySymbol();
  const nextKeySym = transposeKey(curKeySym, semitones);
  const useFlats = shouldUseFlats(curKeySym, semitones);

  const nextRootRaw = nextKeySym.replace(/m$/, '');
  const nextRootCanon = ROOT_NORMALIZE[nextRootRaw] || pState.keyRoot;
  pState.keyRoot = nextRootCanon;

  pState.chords = pState.chords.map(c => transposeChord(c, semitones, useFlats));
  resetChordOrderState();
  savePracticePrefs();

  renderKeyBar();
  renderChordPresets();
  renderDiatonicDrawer();
  renderChordStage();
  resyncActiveDrill('chords');
  pState.onToast(`Transposed to ${getActiveKeyLabel()}`);
}

export function refreshPracticeView() {
  if (!pState.initialized) return;
  if (pState.chords.length > 1) {
    if (pState.displayNextIdx === pState.displayCurrIdx) {
      pState.displayNextIdx = pickNextChordIdx(pState.displayCurrIdx, pState.chords.length, pState.chordShuffle);
    }
    if (pState.displayThenIdx === pState.displayNextIdx) {
      pState.displayThenIdx = pickNextChordIdx(pState.displayNextIdx, pState.chords.length, pState.chordShuffle);
    }
  }
  syncDrillTabsUI();
  syncControlsUI();
  renderKeyBar();
  renderChordPresets();
  renderDiatonicDrawer();
  renderChordBeatDots();
  renderChordStage();
  renderCombinedStrumSection();
  renderStrumPresets();
  renderStrumGrid();
}

export function initPractice({ getLeftHanded, onStart, onStateChange, onWakeLockChange, onToast, onOpenChord } = {}) {
  if (getLeftHanded) pState.getLeftHanded = getLeftHanded;
  if (onStart) pState.onStart = onStart;
  if (onStateChange) pState.onStateChange = onStateChange;
  if (onWakeLockChange) pState.onWakeLockChange = onWakeLockChange;
  if (onToast) pState.onToast = onToast;
  if (onOpenChord) pState.onOpenChord = onOpenChord;
  if (pState.initialized) return;
  pState.initialized = true;

  loadPracticePrefs();
  resetChordOrderState();
  refreshPracticeView();

  // Switch between Chord Transitions & Strumming Grooves
  $('practiceDrillTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-practice-drill]');
    if (!btn) return;
    btn.blur();
    const next = btn.dataset.practiceDrill === 'strum' ? 'strum' : 'chords';
    if (next === pState.drill) return;
    stopPractice();
    pState.drill = next;
    savePracticePrefs();
    syncDrillTabsUI();
  });

  // Multi-Key Selector (Root + Major/Minor)
  $('practiceKeyRootSelect')?.addEventListener('change', e => {
    e.currentTarget.blur();
    const nextRoot = e.target.value;
    if (!CHORD_ROOTS.includes(nextRoot)) return;
    pState.keyRoot = nextRoot;
    renderKeyBar();
    renderDiatonicDrawer();
    if (pState.activePresetId) {
      applyProgressionPreset(pState.activePresetId, { keepBpm: true });
    } else {
      savePracticePrefs();
      renderChordPresets();
    }
  });

  const setKeyQual = nextQual => {
    if (nextQual === pState.keyQual) return;
    pState.keyQual = nextQual;
    renderKeyBar();
    renderDiatonicDrawer();
    const firstPreset = getPresetsForQual(nextQual)[0];
    if (pState.activePresetId && firstPreset) {
      applyProgressionPreset(firstPreset.id, { keepBpm: true });
    } else {
      savePracticePrefs();
      renderChordPresets();
    }
  };
  $('btnPracticeKeyMaj')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setKeyQual('major');
  });
  $('btnPracticeKeyMin')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setKeyQual('minor');
  });

  // Transpose active chord sequence (−1 / +1 semitone)
  $('btnPracticeTransDown')?.addEventListener('click', e => {
    e.currentTarget.blur();
    transposePracticeSequence(-1);
  });
  $('btnPracticeTransUp')?.addEventListener('click', e => {
    e.currentTarget.blur();
    transposePracticeSequence(1);
  });

  // Roman Numeral Progression Presets
  $('practiceChordPresets')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-chord-preset]');
    if (!btn) return;
    btn.blur();
    applyProgressionPreset(btn.dataset.chordPreset, { keepBpm: false });
  });

  // Toggle Collapsible "+ Chords" Drawer
  $('btnPracticeEditSeq')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.drawerOpen = !pState.drawerOpen;
    renderDiatonicDrawer();
  });

  // One-Tap Diatonic Chord Add
  $('practiceDiatonicChips')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-add-diatonic]');
    if (!btn) return;
    btn.blur();
    const chord = btn.dataset.addDiatonic;
    if (!chord) return;
    if (pState.chords.length >= 8) {
      pState.onToast('Maximum 8 chords in a drill');
      return;
    }
    pState.chords.push(chord);
    pState.activePresetId = null;
    resetChordOrderState();
    savePracticePrefs();
    renderChordPresets();
    renderChordStage();
    resyncActiveDrill('chords');
  });

  // Remove chord from active sequence
  $('practiceChordSeq')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-remove-chord-idx]');
    if (!btn) return;
    btn.blur();
    if (pState.chords.length <= 2) {
      pState.onToast('Keep at least 2 chords for transitions');
      return;
    }
    const idx = Number(btn.dataset.removeChordIdx);
    if (idx < 0 || idx >= pState.chords.length) return;
    pState.chords.splice(idx, 1);
    pState.activePresetId = null;
    resetChordOrderState();
    savePracticePrefs();
    renderChordPresets();
    renderChordStage();
    resyncActiveDrill('chords');
  });

  // Add custom chord to sequence
  const addCustomChord = () => {
    const input = $('practiceAddChordInput');
    if (!input) return;
    const raw = input.value.trim().replace(/[\[\]]/g, '');
    if (!raw) return;
    if (!isPlayableChord(raw)) {
      pState.onToast(`"${raw}" is not a valid chord symbol`);
      return;
    }
    if (pState.chords.length >= 8) {
      pState.onToast('Maximum 8 chords in a drill');
      return;
    }
    pState.chords.push(raw);
    pState.activePresetId = null;
    input.value = '';
    resetChordOrderState();
    savePracticePrefs();
    renderChordPresets();
    renderChordStage();
    resyncActiveDrill('chords');
  };

  $('btnPracticeAddChord')?.addEventListener('click', e => {
    e.currentTarget.blur();
    addCustomChord();
  });
  $('practiceAddChordInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCustomChord();
    }
  });

  // Tap or press Enter/Space on Now Playing / Up Next / Then diagram (Peek when Hidden, Modal otherwise)
  const bindStageBox = (el, slotKey) => {
    if (!el) return;
    const activate = () => {
      if (pState.chordHideDiagram) {
        if (slotKey === 'curr') pState.peekCurrent = !pState.peekCurrent;
        else if (slotKey === 'next') pState.peekNext = !pState.peekNext;
        else pState.peekThen = !pState.peekThen;
        renderChordStage();
        return;
      }
      const name = el.dataset.chord;
      if (name) pState.onOpenChord(name);
    };
    el.addEventListener('click', activate);
    el.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      activate();
    });
  };
  bindStageBox($('practiceCurrChordSvg'), 'curr');
  bindStageBox($('practiceNextChordSvg'), 'next');
  bindStageBox($('practiceThenChordSvg'), 'then');

  // Voicing Switcher (< 1/4 >) on Now Playing
  const stepCurrentVoicing = delta => {
    const currName = pState.chords[pState.displayCurrIdx];
    if (!currName) return;
    const positions = getChordPositions(currName).positions;
    if (positions.length <= 1) return;
    const cur = getVoicingIndexForChord(currName, positions.length);
    pState.voicingByChord[currName] = ((cur + delta) % positions.length + positions.length) % positions.length;
    savePracticePrefs();
    renderChordStage();
  };
  $('btnPracticeVoicingPrev')?.addEventListener('click', e => {
    e.currentTarget.blur();
    stepCurrentVoicing(-1);
  });
  $('btnPracticeVoicingNext')?.addEventListener('click', e => {
    e.currentTarget.blur();
    stepCurrentVoicing(1);
  });

  // Combined Strumming Groove selector inside Chord Transitions
  $('practiceCombinedStrumSelect')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.combinedGrooveId = e.target.value;
    savePracticePrefs();
    renderCombinedStrumSection();
    resyncActiveDrill('chords');
  });

  // Chord Transitions Controls
  const setChordBpm = val => {
    pState.chordBpm = clampBpm(val);
    syncControlsUI();
    savePracticePrefs();
  };
  $('practiceChordBpmSlider')?.addEventListener('input', e => setChordBpm(e.target.value));
  $('btnPracticeChordBpmDown')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setChordBpm(pState.chordBpm - 5);
  });
  $('btnPracticeChordBpmUp')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setChordBpm(pState.chordBpm + 5);
  });

  $('practiceBeatsPerChord')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.beatsPerChord = Number(e.target.value) || 4;
    pState.schedChordBeat = 0;
    pState.schedSubStep = 0;
    renderChordBeatDots();
    renderCombinedStrumSection();
    savePracticePrefs();
    resyncActiveDrill('chords');
  });

  $('practiceChordTimerSelect')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.chordTimerSec = Number(e.target.value) || 0;
    savePracticePrefs();
    if (pState.running && pState.runningDrill === 'chords') {
      stopSessionTimer();
      if (pState.chordTimerSec > 0) beginSessionTimerIfConfigured('chords');
      else setChordReadout('', false);
    }
  });

  // Chord Practice Pill Toggles
  $('btnPracticeChordClick')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.chordClick = !pState.chordClick;
    syncControlsUI();
    savePracticePrefs();
  });

  $('btnPracticeChordCountIn')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.chordCountIn = !pState.chordCountIn;
    syncControlsUI();
    savePracticePrefs();
  });

  $('btnPracticeChordShuffle')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.chordShuffle = !pState.chordShuffle;
    if (!pState.running) {
      pState.displayNextIdx = pickNextChordIdx(pState.displayCurrIdx, pState.chords.length, pState.chordShuffle);
      pState.displayThenIdx = pickNextChordIdx(pState.displayNextIdx, pState.chords.length, pState.chordShuffle);
      renderChordStage();
    } else if (pState.runningDrill === 'chords') {
      resyncActiveDrill('chords');
    }
    syncControlsUI();
    savePracticePrefs();
  });

  $('btnPracticeChordHide')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.chordHideDiagram = !pState.chordHideDiagram;
    pState.peekCurrent = false;
    pState.peekNext = false;
    pState.peekThen = false;
    syncControlsUI();
    renderChordStage();
    savePracticePrefs();
  });

  $('btnPracticeChordStrum')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.chordWithStrum = !pState.chordWithStrum;
    syncControlsUI();
    renderCombinedStrumSection();
    savePracticePrefs();
    resyncActiveDrill('chords');
  });

  $('btnPracticeChordToggle')?.addEventListener('click', e => {
    e.currentTarget.blur();
    if (pState.running && pState.runningDrill === 'chords') stopPractice();
    else startPractice('chords');
  });

  // Strumming Grooves Presets
  $('practiceStrumPresets')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-strum-preset]');
    if (!btn) return;
    btn.blur();
    const preset = STRUM_PRESETS.find(p => p.id === btn.dataset.strumPreset);
    if (!preset) return;
    pState.strumGrid = preset.grid;
    pState.strumPattern = preset.pattern;
    pState.strumBpm = preset.bpm;
    pState.schedStrumSlotIdx = 0;
    savePracticePrefs();
    syncControlsUI();
    renderStrumPresets();
    renderStrumGrid();
    resyncActiveDrill('strum');
  });

  // Strumming Grid Selector
  $('practiceStrumGridSelect')?.addEventListener('change', e => {
    e.currentTarget.blur();
    const prevGrid = pState.strumGrid;
    const nextGrid = e.target.value || '8th';
    pState.strumGrid = nextGrid;
    pState.strumPattern = remapStrumSteps(pState.strumPattern, prevGrid, nextGrid, false);
    pState.schedStrumSlotIdx = 0;
    savePracticePrefs();
    syncControlsUI();
    renderStrumPresets();
    renderStrumGrid();
    resyncActiveDrill('strum');
  });

  // Tap any beat slot in Strumming Practice to customize (live-safe while running)
  $('practiceStrumGrid')?.addEventListener('click', e => {
    const slotBtn = e.target.closest('[data-strum-slot]');
    if (!slotBtn) return;
    slotBtn.blur();
    const slotIdx = Number(slotBtn.dataset.strumSlot);
    const nextVal = cycleStrumSlot(pState.strumPattern, slotIdx, pState.strumGrid, false);
    if (nextVal === null) return;
    pState.strumPattern = nextVal;
    savePracticePrefs();
    renderStrumPresets();
    renderStrumGrid();
  });

  // Strumming Controls
  const setStrumBpm = val => {
    pState.strumBpm = clampBpm(val);
    syncControlsUI();
    savePracticePrefs();
  };
  $('practiceStrumBpmSlider')?.addEventListener('input', e => setStrumBpm(e.target.value));
  $('btnPracticeStrumBpmDown')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setStrumBpm(pState.strumBpm - 5);
  });
  $('btnPracticeStrumBpmUp')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setStrumBpm(pState.strumBpm + 5);
  });

  $('practiceStrumTimerSelect')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.strumTimerSec = Number(e.target.value) || 0;
    savePracticePrefs();
    if (pState.running && pState.runningDrill === 'strum') {
      stopSessionTimer();
      if (pState.strumTimerSec > 0) beginSessionTimerIfConfigured('strum');
    }
  });

  $('btnPracticeStrumClick')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.strumClick = !pState.strumClick;
    syncControlsUI();
    savePracticePrefs();
  });

  $('btnPracticeStrumCountIn')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.strumCountIn = !pState.strumCountIn;
    syncControlsUI();
    savePracticePrefs();
  });

  $('btnPracticeStrumClear')?.addEventListener('click', e => {
    e.currentTarget.blur();
    pState.strumPattern = '';
    savePracticePrefs();
    renderStrumPresets();
    renderStrumGrid();
  });

  $('btnPracticeStrumToggle')?.addEventListener('click', e => {
    e.currentTarget.blur();
    if (pState.running && pState.runningDrill === 'strum') stopPractice();
    else startPractice('strum');
  });
}