const STORAGE_TUNER_KEY = 'delights_chords_tuner_v1';

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_NAMES_FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

// Comfortable in-tune tolerance with hysteresis (matches 15.2% green center zone in styles.css)
const IN_TUNE_ENTER_CENTS = 6;
const IN_TUNE_EXIT_CENTS = 8;
const IN_TUNE_HOLD_MS = 380;

export const TUNING_PRESETS = {
  standard: {
    label: 'Standard',
    useFlats: false,
    strings: [
      { str: 6, label: 'E', note: 'E2', freq: 82.41 },
      { str: 5, label: 'A', note: 'A2', freq: 110.00 },
      { str: 4, label: 'D', note: 'D3', freq: 146.83 },
      { str: 3, label: 'G', note: 'G3', freq: 196.00 },
      { str: 2, label: 'B', note: 'B3', freq: 246.94 },
      { str: 1, label: 'e', note: 'E4', freq: 329.63 }
    ]
  },
  dropD: {
    label: 'Drop D',
    useFlats: false,
    strings: [
      { str: 6, label: 'D', note: 'D2', freq: 73.42 },
      { str: 5, label: 'A', note: 'A2', freq: 110.00 },
      { str: 4, label: 'D', note: 'D3', freq: 146.83 },
      { str: 3, label: 'G', note: 'G3', freq: 196.00 },
      { str: 2, label: 'B', note: 'B3', freq: 246.94 },
      { str: 1, label: 'e', note: 'E4', freq: 329.63 }
    ]
  },
  eb: {
    label: 'Half-Step Down (Eb)',
    useFlats: true,
    strings: [
      { str: 6, label: 'Eb', note: 'Eb2', freq: 77.78 },
      { str: 5, label: 'Ab', note: 'Ab2', freq: 103.83 },
      { str: 4, label: 'Db', note: 'Db3', freq: 138.59 },
      { str: 3, label: 'Gb', note: 'Gb3', freq: 185.00 },
      { str: 2, label: 'Bb', note: 'Bb3', freq: 233.08 },
      { str: 1, label: 'eb', note: 'Eb4', freq: 311.13 }
    ]
  },
  dStandard: {
    label: 'Full-Step Down (D)',
    useFlats: true,
    strings: [
      { str: 6, label: 'D', note: 'D2', freq: 73.42 },
      { str: 5, label: 'G', note: 'G2', freq: 98.00 },
      { str: 4, label: 'C', note: 'C3', freq: 130.81 },
      { str: 3, label: 'F', note: 'F3', freq: 174.61 },
      { str: 2, label: 'A', note: 'A3', freq: 220.00 },
      { str: 1, label: 'd', note: 'D4', freq: 293.66 }
    ]
  },
  openG: {
    label: 'Open G',
    useFlats: false,
    strings: [
      { str: 6, label: 'D', note: 'D2', freq: 73.42 },
      { str: 5, label: 'G', note: 'G2', freq: 98.00 },
      { str: 4, label: 'D', note: 'D3', freq: 146.83 },
      { str: 3, label: 'G', note: 'G3', freq: 196.00 },
      { str: 2, label: 'B', note: 'B3', freq: 246.94 },
      { str: 1, label: 'd', note: 'D4', freq: 293.66 }
    ]
  },
  dadgad: {
    label: 'DADGAD',
    useFlats: false,
    strings: [
      { str: 6, label: 'D', note: 'D2', freq: 73.42 },
      { str: 5, label: 'A', note: 'A2', freq: 110.00 },
      { str: 4, label: 'D', note: 'D3', freq: 146.83 },
      { str: 3, label: 'G', note: 'G3', freq: 196.00 },
      { str: 2, label: 'A', note: 'A3', freq: 220.00 },
      { str: 1, label: 'd', note: 'D4', freq: 293.66 }
    ]
  }
};

// SVG 3+3 acoustic headstock string geometry (bottom nut -> tuning post)
const HEADSTOCK_SVG_STRINGS = [
  { str: 6, nutX: 58.0, postX: 58, postY: 156, pegX: 10, width: 2.5 },
  { str: 5, nutX: 70.8, postX: 56, postY: 104, pegX: 10, width: 2.2 },
  { str: 4, nutX: 83.6, postX: 54, postY: 52,  pegX: 10, width: 1.9 },
  { str: 3, nutX: 96.4, postX: 126, postY: 52, pegX: 170, width: 1.6 },
  { str: 2, nutX: 109.2, postX: 124, postY: 104, pegX: 170, width: 1.35 },
  { str: 1, nutX: 122.0, postX: 122, postY: 156, pegX: 170, width: 1.1 }
];

const $ = id => document.getElementById(id);

const dom = {
  note: null,
  octave: null,
  freq: null,
  status: null,
  cents: null,
  needle: null,
  meterCenter: null,
  badge: null,
  stringsRow: null,
  lockBtn: null,
  toggleBtn: null,
  presetSelect: null,
  calibSelect: null,
  stringsByNum: new Map() // strNum -> { peg, line, post }
};

const lastUi = {
  note: null,
  noteCls: null,
  octave: null,
  freq: null,
  cents: null,
  needleLeft: null,
  needleInTune: null,
  centerConfirmed: null,
  status: null,
  statusCls: null,
  badge: null,
  highlightStr: null,
  highlightInTune: false
};

const tunerState = {
  initialized: false,
  running: false,
  startSeq: 0,
  presetKey: 'standard',
  a4: 440,
  lockedStr: null, // null = Auto Detect, or 1..6 = locked target string

  audioCtx: null,
  stream: null,
  highpass: null,
  lowpass: null,
  analyser: null,
  buffer: null,
  yinBuf: null,
  rafId: null,
  lastAnalyzeTs: 0,
  lastSignalTs: 0,

  // Pitch smoothing, median filter & visual in-tune hysteresis
  freqWindow: [],
  jumpCandidateFreq: 0,
  jumpHits: 0,
  smoothCents: 0,
  smoothFreq: 0,
  lastMatchedStr: null,
  isInTune: false,
  inTuneSinceTs: 0,
  inTuneConfirmed: false,

  onToast: () => {},
  onWakeLockChange: () => {}
};

function cacheDomRefs() {
  dom.note = $('tunerNote');
  dom.octave = $('tunerOctave');
  dom.freq = $('tunerFreq');
  dom.status = $('tunerStatus');
  dom.cents = $('tunerCents');
  dom.needle = $('tunerNeedle');
  dom.meterCenter = document.querySelector('#viewTuner .tuner-meter-center');
  dom.badge = $('tunerTargetBadge');
  dom.stringsRow = $('tunerStringsRow');
  dom.lockBtn = $('btnTunerLock');
  dom.toggleBtn = $('btnTunerToggle');
  dom.presetSelect = $('tunerPresetSelect');
  dom.calibSelect = $('tunerCalibSelect');
}

function loadTunerPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_TUNER_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.presetKey && TUNING_PRESETS[saved.presetKey]) {
      tunerState.presetKey = saved.presetKey;
    }
    const a4 = Number(saved.a4);
    if ([432, 440, 442, 444].includes(a4)) {
      tunerState.a4 = a4;
    }
  } catch {}
}

function saveTunerPrefs() {
  try {
    localStorage.setItem(STORAGE_TUNER_KEY, JSON.stringify({
      presetKey: tunerState.presetKey,
      a4: tunerState.a4
    }));
  } catch {}
}

export function matchTuningPresetKey(tuningStr = '') {
  const s = String(tuningStr || '').trim().toLowerCase();
  if (!s || s === 'standard' || s.startsWith('standard ')) return 'standard';
  if (s.includes('drop d')) return 'dropD';
  if (s.includes('half-step') || s.includes('half step') || s === 'eb' || s.includes('(eb)') || s.includes('eb standard')) return 'eb';
  if (s.includes('full-step') || s.includes('full step') || s === 'd standard' || s.includes('(d)') || s === 'd') return 'dStandard';
  if (s.includes('open g')) return 'openG';
  if (s.includes('dadgad')) return 'dadgad';
  return null;
}

function getPresetConfig() {
  return TUNING_PRESETS[tunerState.presetKey] || TUNING_PRESETS.standard;
}

function getCurrentPresetStrings() {
  const ratio = tunerState.a4 / 440;
  return getPresetConfig().strings.map(s => ({
    ...s,
    noteName: s.note.replace(/\d+$/, ''),
    octave: s.note.slice(-1),
    freq: s.freq * ratio
  }));
}

function getLockedStringObj() {
  if (tunerState.lockedStr === null) return null;
  return getCurrentPresetStrings().find(s => s.str === tunerState.lockedStr) || null;
}

function getIdleStatusMessage() {
  const lockedObj = getLockedStringObj();
  if (tunerState.running) {
    return lockedObj ? `Pluck String ${lockedObj.str} (${lockedObj.note})` : 'Listening… pluck a string';
  }
  return lockedObj ? `Locked ${lockedObj.note} — tap Start Mic` : 'Tap Start Mic to tune';
}

function resetPitchTracking() {
  tunerState.freqWindow = [];
  tunerState.jumpCandidateFreq = 0;
  tunerState.jumpHits = 0;
  tunerState.smoothFreq = 0;
  tunerState.smoothCents = 0;
  tunerState.lastSignalTs = 0;
  tunerState.lastMatchedStr = null;
  tunerState.isInTune = false;
  tunerState.inTuneSinceTs = 0;
  tunerState.inTuneConfirmed = false;
}

function getMedianValue(arr) {
  if (!arr.length) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

// Gentle center-magnified meter curve: ±6¢ maps cleanly to ±7.6% (15.2% center green zone)
function centsToNeedlePercent(cents) {
  const clamped = Math.max(-50, Math.min(50, cents));
  const norm = Math.abs(clamped) / 50;
  const offset = Math.sign(clamped) * Math.pow(norm, 0.85) * 46;
  return `${(50 + offset).toFixed(1)}%`;
}

function freqToNoteInfo(freq, useFlats = false) {
  const midiFloat = 69 + 12 * Math.log2(freq / tunerState.a4);
  const midi = Math.round(midiFloat);
  const names = useFlats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  const noteName = names[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  const exactFreq = tunerState.a4 * Math.pow(2, (midi - 69) / 12);
  const cents = 1200 * Math.log2(freq / exactFreq);
  return { noteName, octave, cents, midi };
}

function findTargetString(freq) {
  const strings = getCurrentPresetStrings();

  if (tunerState.lockedStr !== null) {
    const locked = strings.find(s => s.str === tunerState.lockedStr);
    if (locked) {
      const cents = 1200 * Math.log2(freq / locked.freq);
      return { ...locked, cents, isLocked: true };
    }
  }

  let best = null;
  let bestAbsCents = Infinity;

  for (const s of strings) {
    const cents = 1200 * Math.log2(freq / s.freq);
    const absCents = Math.abs(cents);
    if (absCents < bestAbsCents) {
      bestAbsCents = absCents;
      best = { ...s, cents, isLocked: false };
    }
  }
  return best && bestAbsCents <= 220 ? best : null;
}

// YIN fundamental frequency estimator with acoustic low-string (E2/A2) sub-harmonic octave guard
function detectPitchYIN(buf, sampleRate) {
  let rmsSum = 0;
  for (let i = 0; i < buf.length; i++) {
    rmsSum += buf[i] * buf[i];
  }
  const rms = Math.sqrt(rmsSum / buf.length);
  if (rms < 0.010) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / 1050));
  const maxLag = Math.min(Math.floor(sampleRate / 62), Math.floor(buf.length / 2) - 1);
  if (maxLag <= minLag) return null;

  const windowSize = Math.min(1536, buf.length - maxLag - 1);
  if (!tunerState.yinBuf || tunerState.yinBuf.length <= maxLag) {
    tunerState.yinBuf = new Float32Array(maxLag + 2);
  }
  const yin = tunerState.yinBuf;
  yin[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    let diff = 0;
    for (let i = 0; i < windowSize; i++) {
      const delta = buf[i] - buf[i + tau];
      diff += delta * delta;
    }
    runningSum += diff;
    yin[tau] = runningSum > 0 ? (diff * tau) / runningSum : 1;
  }

  const threshold = 0.14;
  let bestTau = -1;

  for (let tau = minLag; tau < maxLag; tau++) {
    if (yin[tau] < threshold) {
      while (tau + 1 < maxLag && yin[tau + 1] < yin[tau]) {
        tau++;
      }
      bestTau = tau;
      break;
    }
  }

  if (bestTau === -1) {
    let minVal = 0.23;
    for (let tau = minLag; tau < maxLag; tau++) {
      if (yin[tau] < minVal) {
        minVal = yin[tau];
        bestTau = tau;
      }
    }
  }

  if (bestTau === -1) return null;

  // Sub-harmonic octave guard: on acoustic low strings (D2/E2/A2), a loud 2nd harmonic can trigger
  // an early dip while the true fundamental at 2*tau produces a strictly deeper YIN minimum.
  const subCenter = bestTau * 2;
  if (subCenter < maxLag - 2) {
    const searchRadius = Math.max(2, Math.round(subCenter * 0.03));
    const lo = Math.max(minLag, subCenter - searchRadius);
    const hi = Math.min(maxLag - 1, subCenter + searchRadius);

    let subTau = -1;
    let subMin = 1;
    for (let t = lo; t <= hi; t++) {
      if (yin[t] < subMin) {
        subMin = yin[t];
        subTau = t;
      }
    }

    if (subTau > 0) {
      const bestVal = yin[bestTau];
      const detectedFreq = sampleRate / bestTau;
      const lockedObj = getLockedStringObj();
      const matchesLockedOctave = Boolean(
        lockedObj &&
        Math.abs(1200 * Math.log2(detectedFreq / (lockedObj.freq * 2))) <= 120 &&
        subMin < 0.20
      );

      if (matchesLockedOctave || (bestVal > 0.035 && subMin < bestVal * 0.68 && subMin < 0.12)) {
        bestTau = subTau;
      }
    }
  }

  // Parabolic interpolation for sub-sample precision
  let betterTau = bestTau;
  if (bestTau > 1 && bestTau < maxLag) {
    const s0 = yin[bestTau - 1];
    const s1 = yin[bestTau];
    const s2 = yin[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-6) {
      betterTau = bestTau + (s2 - s0) / denom;
    }
  }

  const freq = sampleRate / betterTau;
  if (!Number.isFinite(freq) || freq < 60 || freq > 1100) return null;
  return freq;
}

function buildPegButtonHtml(s) {
  const locked = tunerState.lockedStr === s.str;
  return `
    <button type="button" class="tuner-peg-btn${locked ? ' locked' : ''}" data-tuner-str="${s.str}" aria-pressed="${locked}" title="Lock String ${s.str} • ${s.note} (${s.freq.toFixed(1)} Hz)">
      <span class="tuner-peg-note">${s.label}</span>
      <span class="tuner-peg-num">${s.str}</span>
    </button>
  `;
}

function buildHeadstockSvgHtml() {
  const shafts = HEADSTOCK_SVG_STRINGS.map(g => `
    <line class="hs-shaft" x1="${g.pegX}" y1="${g.postY}" x2="${g.postX}" y2="${g.postY}" />
  `).join('');

  const stringLines = HEADSTOCK_SVG_STRINGS.map(g => {
    const locked = tunerState.lockedStr === g.str ? ' locked' : '';
    return `
      <polyline class="hs-string${locked}" data-svg-str="${g.str}" points="${g.nutX},238 ${g.nutX},202 ${g.postX},${g.postY}" stroke-width="${g.width}" />
    `;
  }).join('');

  const posts = HEADSTOCK_SVG_STRINGS.map(g => {
    const locked = tunerState.lockedStr === g.str ? ' locked' : '';
    return `
      <g class="hs-post${locked}" data-svg-post="${g.str}">
        <circle cx="${g.postX}" cy="${g.postY}" r="8.5" class="hs-post-ring" />
        <circle cx="${g.postX}" cy="${g.postY}" r="3.4" class="hs-post-core" />
      </g>
    `;
  }).join('');

  return `
    <svg class="tuner-headstock-svg" viewBox="0 0 180 240" aria-hidden="true">
      <defs>
        <linearGradient id="hsWoodGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#212534" />
          <stop offset="55%" stop-color="#171b26" />
          <stop offset="100%" stop-color="#13161f" />
        </linearGradient>
      </defs>
      ${shafts}
      <!-- Neck & Fretboard -->
      <rect x="50" y="202" width="80" height="38" fill="var(--dl-surface, #13161f)" stroke="var(--dl-border, #282e3f)" stroke-width="1.4" />
      <line x1="51" y1="226" x2="129" y2="226" stroke="rgb(var(--dl-muted-rgb, 142 151 168) / 0.42)" stroke-width="1.6" />
      <!-- Acoustic 3+3 Headstock Silhouette -->
      <path d="M 50 198 L 46 184 C 42 150, 34 90, 32 32 C 32 22, 42 16, 56 16 C 72 16, 78 22, 90 22 C 102 22, 108 16, 124 16 C 138 16, 148 22, 148 32 C 146 90, 138 150, 134 184 L 130 198 Z" fill="url(#hsWoodGrad)" stroke="var(--dl-border, #282e3f)" stroke-width="2" />
      <!-- Subtle Inlay Brand Mark -->
      <circle cx="90" cy="40" r="3.2" fill="var(--dl-accent, #c28e5c)" opacity="0.8" />
      <!-- Nut -->
      <rect x="48" y="196" width="84" height="7" rx="2.5" fill="var(--dl-text, #f3f4f6)" opacity="0.9" />
      <!-- Guitar Strings -->
      ${stringLines}
      <!-- Tuning Posts -->
      ${posts}
    </svg>
  `;
}

function renderHeadstock() {
  const wrap = dom.stringsRow;
  if (!wrap) return;
  const strings = getCurrentPresetStrings();
  const byStr = Object.fromEntries(strings.map(s => [s.str, s]));

  // Physically accurate 3+3 layout: left top-to-bottom = 4, 5, 6 | right top-to-bottom = 3, 2, 1
  const leftPegs = [byStr[4], byStr[5], byStr[6]].map(buildPegButtonHtml).join('');
  const rightPegs = [byStr[3], byStr[2], byStr[1]].map(buildPegButtonHtml).join('');

  wrap.innerHTML = `
    <div class="headstock-layout">
      <div class="headstock-pegs left">${leftPegs}</div>
      <div class="headstock-center">${buildHeadstockSvgHtml()}</div>
      <div class="headstock-pegs right">${rightPegs}</div>
    </div>
  `;

  // Cache per-string nodes once so the animation loop performs zero DOM queries
  dom.stringsByNum.clear();
  for (let str = 1; str <= 6; str++) {
    dom.stringsByNum.set(str, {
      peg: wrap.querySelector(`.tuner-peg-btn[data-tuner-str="${str}"]`),
      line: wrap.querySelector(`[data-svg-str="${str}"]`),
      post: wrap.querySelector(`[data-svg-post="${str}"]`)
    });
  }
  lastUi.highlightStr = null;
  lastUi.highlightInTune = false;
}

function updateLockUI(forceBadge = false) {
  const lockedObj = getLockedStringObj();

  if (dom.lockBtn) {
    if (lockedObj) {
      dom.lockBtn.textContent = `🔒 ${lockedObj.note}`;
      dom.lockBtn.classList.add('active');
      dom.lockBtn.setAttribute('aria-pressed', 'true');
    } else {
      dom.lockBtn.textContent = '🔓 Auto';
      dom.lockBtn.classList.remove('active');
      dom.lockBtn.setAttribute('aria-pressed', 'false');
    }
  }

  if (forceBadge || !tunerState.lastSignalTs) {
    const nextBadge = lockedObj
      ? `🔒 String ${lockedObj.str} • ${lockedObj.note} (${lockedObj.freq.toFixed(1)} Hz)`
      : `Auto Detect • A4 ${tunerState.a4} Hz`;
    if (dom.badge && lastUi.badge !== nextBadge) {
      dom.badge.textContent = nextBadge;
      lastUi.badge = nextBadge;
    }

    const nextStatus = getIdleStatusMessage();
    if (dom.status) {
      if (lastUi.status !== nextStatus) {
        dom.status.textContent = nextStatus;
        lastUi.status = nextStatus;
      }
      if (lastUi.statusCls !== 'tuner-status') {
        dom.status.className = 'tuner-status';
        lastUi.statusCls = 'tuner-status';
      }
    }
  }

  for (const [strNum, refs] of dom.stringsByNum.entries()) {
    const isLocked = strNum === tunerState.lockedStr;
    if (refs.peg) {
      refs.peg.classList.toggle('locked', isLocked);
      refs.peg.setAttribute('aria-pressed', String(isLocked));
    }
    if (refs.line) refs.line.classList.toggle('locked', isLocked);
    if (refs.post) refs.post.classList.toggle('locked', isLocked);
  }
}

function clearStringHighlights() {
  if (lastUi.highlightStr !== null) {
    const prev = dom.stringsByNum.get(lastUi.highlightStr);
    if (prev) {
      prev.peg?.classList.remove('active', 'in-tune');
      prev.line?.classList.remove('active', 'in-tune');
      prev.post?.classList.remove('active', 'in-tune');
    }
    lastUi.highlightStr = null;
    lastUi.highlightInTune = false;
  }
}

function highlightDetectedString(strNum, inTune) {
  if (lastUi.highlightStr === strNum && lastUi.highlightInTune === inTune) return;

  if (lastUi.highlightStr !== null && lastUi.highlightStr !== strNum) {
    const prev = dom.stringsByNum.get(lastUi.highlightStr);
    if (prev) {
      prev.peg?.classList.remove('active', 'in-tune');
      prev.line?.classList.remove('active', 'in-tune');
      prev.post?.classList.remove('active', 'in-tune');
    }
  }

  const next = dom.stringsByNum.get(strNum);
  if (next) {
    const isOff = !inTune;
    next.peg?.classList.toggle('active', isOff);
    next.peg?.classList.toggle('in-tune', inTune);
    next.line?.classList.toggle('active', isOff);
    next.line?.classList.toggle('in-tune', inTune);
    next.post?.classList.toggle('active', isOff);
    next.post?.classList.toggle('in-tune', inTune);
  }

  lastUi.highlightStr = strNum;
  lastUi.highlightInTune = inTune;
}

function resetTunerDisplay(message = null) {
  if (dom.note) {
    if (lastUi.note !== '—') {
      dom.note.textContent = '—';
      lastUi.note = '—';
    }
    if (lastUi.noteCls !== 'tuner-note') {
      dom.note.className = 'tuner-note';
      lastUi.noteCls = 'tuner-note';
    }
  }
  if (dom.octave && lastUi.octave !== '') {
    dom.octave.textContent = '';
    lastUi.octave = '';
  }
  if (dom.freq && lastUi.freq !== '0.0 Hz') {
    dom.freq.textContent = '0.0 Hz';
    lastUi.freq = '0.0 Hz';
  }
  if (dom.cents && lastUi.cents !== '0 ¢') {
    dom.cents.textContent = '0 ¢';
    lastUi.cents = '0 ¢';
  }
  if (dom.needle) {
    if (lastUi.needleLeft !== '50%') {
      dom.needle.style.left = '50%';
      lastUi.needleLeft = '50%';
    }
    if (lastUi.needleInTune !== false) {
      dom.needle.classList.remove('in-tune');
      lastUi.needleInTune = false;
    }
  }
  if (dom.meterCenter && lastUi.centerConfirmed !== false) {
    dom.meterCenter.classList.remove('confirmed');
    lastUi.centerConfirmed = false;
  }

  clearStringHighlights();
  updateLockUI(true);

  if (message && dom.status) {
    if (lastUi.status !== message) {
      dom.status.textContent = message;
      lastUi.status = message;
    }
    if (lastUi.statusCls !== 'tuner-status') {
      dom.status.className = 'tuner-status';
      lastUi.statusCls = 'tuner-status';
    }
  }
}

function applyStringLock(strNum) {
  tunerState.lockedStr = strNum;
  resetPitchTracking();
  resetTunerDisplay();
}

function updateToggleButton() {
  const btn = dom.toggleBtn;
  if (!btn) return;
  if (tunerState.running) {
    btn.textContent = 'Stop Mic';
    btn.classList.remove('btn-primary');
    btn.classList.add('btn-danger');
  } else {
    btn.textContent = 'Start Mic';
    btn.classList.remove('btn-danger');
    btn.classList.add('btn-primary');
  }
}

function updatePitchUI(freq, ts) {
  const preset = getPresetConfig();
  let didJump = false;

  if (tunerState.smoothFreq <= 0) {
    tunerState.freqWindow = [freq];
    tunerState.smoothFreq = freq;
    tunerState.jumpHits = 0;
    didJump = true;
  } else {
    const relDiff = Math.abs(freq - tunerState.smoothFreq) / tunerState.smoothFreq;
    if (relDiff >= 0.08) {
      // Guard against 1-frame pluck/harmonic spikes; require 2 agreeing frames to switch pitch
      if (
        tunerState.jumpCandidateFreq > 0 &&
        Math.abs(freq - tunerState.jumpCandidateFreq) / tunerState.jumpCandidateFreq < 0.05
      ) {
        tunerState.jumpHits++;
      } else {
        tunerState.jumpCandidateFreq = freq;
        tunerState.jumpHits = 1;
      }

      if (tunerState.jumpHits < 2) {
        return;
      }

      tunerState.freqWindow = [tunerState.jumpCandidateFreq, freq];
      tunerState.smoothFreq = freq;
      tunerState.jumpCandidateFreq = 0;
      tunerState.jumpHits = 0;
      tunerState.isInTune = false;
      tunerState.inTuneSinceTs = 0;
      tunerState.inTuneConfirmed = false;
      didJump = true;
    } else {
      tunerState.jumpCandidateFreq = 0;
      tunerState.jumpHits = 0;
      tunerState.freqWindow.push(freq);
      if (tunerState.freqWindow.length > 5) {
        tunerState.freqWindow.shift();
      }
      const medianFreq = getMedianValue(tunerState.freqWindow);
      tunerState.smoothFreq = tunerState.smoothFreq * 0.72 + medianFreq * 0.28;
    }
  }

  const target = findTargetString(tunerState.smoothFreq);
  const info = freqToNoteInfo(tunerState.smoothFreq, preset.useFlats);
  const displayCents = target ? target.cents : info.cents;

  // Reset cents smoothing immediately on string/pitch jump so needle never flashes green across 0
  const targetChanged = (target ? target.str : null) !== tunerState.lastMatchedStr;
  tunerState.lastMatchedStr = target ? target.str : null;

  if (didJump || targetChanged) {
    tunerState.smoothCents = displayCents;
    tunerState.isInTune = false;
    tunerState.inTuneSinceTs = 0;
    tunerState.inTuneConfirmed = false;
  } else {
    tunerState.smoothCents = tunerState.smoothCents * 0.68 + displayCents * 0.32;
  }

  const absSmoothCents = Math.abs(tunerState.smoothCents);
  const roundedCents = Math.round(tunerState.smoothCents);

  // Hysteresis: enter green at ±6¢, hold green smoothly until drifting past ±8¢
  if (tunerState.isInTune) {
    if (absSmoothCents > IN_TUNE_EXIT_CENTS) {
      tunerState.isInTune = false;
      tunerState.inTuneSinceTs = 0;
      tunerState.inTuneConfirmed = false;
    }
  } else if (absSmoothCents <= IN_TUNE_ENTER_CENTS) {
    tunerState.isInTune = true;
    tunerState.inTuneSinceTs = ts;
    tunerState.inTuneConfirmed = false;
  }

  if (tunerState.isInTune && tunerState.inTuneSinceTs && ts - tunerState.inTuneSinceTs >= IN_TUNE_HOLD_MS) {
    tunerState.inTuneConfirmed = true;
  }

  const inTune = tunerState.isInTune;
  const confirmed = tunerState.inTuneConfirmed;
  const needlePct = centsToNeedlePercent(tunerState.smoothCents);

  // Use matched string spelling when close to target so Eb/Db/Gb badge & note always match
  const useTargetSpelling = target && Math.abs(target.cents) <= 50;
  const displayNote = useTargetSpelling ? target.noteName : info.noteName;
  const displayOctave = useTargetSpelling ? target.octave : String(info.octave);
  const noteCls = `tuner-note ${inTune ? 'in-tune' : (roundedCents < 0 ? 'flat' : 'sharp')}`;
  const freqText = `${tunerState.smoothFreq.toFixed(1)} Hz`;
  const centsText = `${roundedCents > 0 ? '+' : ''}${roundedCents} ¢`;

  if (dom.note) {
    if (lastUi.note !== displayNote) {
      dom.note.textContent = displayNote;
      lastUi.note = displayNote;
    }
    if (lastUi.noteCls !== noteCls) {
      dom.note.className = noteCls;
      lastUi.noteCls = noteCls;
    }
  }
  if (dom.octave && lastUi.octave !== displayOctave) {
    dom.octave.textContent = displayOctave;
    lastUi.octave = displayOctave;
  }
  if (dom.freq && lastUi.freq !== freqText) {
    dom.freq.textContent = freqText;
    lastUi.freq = freqText;
  }
  if (dom.cents && lastUi.cents !== centsText) {
    dom.cents.textContent = centsText;
    lastUi.cents = centsText;
  }

  if (dom.needle) {
    if (lastUi.needleLeft !== needlePct) {
      dom.needle.style.left = needlePct;
      lastUi.needleLeft = needlePct;
    }
    if (lastUi.needleInTune !== inTune) {
      dom.needle.classList.toggle('in-tune', inTune);
      lastUi.needleInTune = inTune;
    }
  }

  if (dom.meterCenter && lastUi.centerConfirmed !== confirmed) {
    dom.meterCenter.classList.toggle('confirmed', confirmed);
    lastUi.centerConfirmed = confirmed;
  }

  let statusText;
  let statusCls;
  if (confirmed) {
    statusText = 'In Tune ✓';
    statusCls = 'tuner-status in-tune confirmed';
  } else if (inTune) {
    statusText = 'In Tune';
    statusCls = 'tuner-status in-tune';
  } else if (roundedCents < 0) {
    statusText = 'Tune Up (Flat ♭)';
    statusCls = 'tuner-status off-pitch';
  } else {
    statusText = 'Tune Down (Sharp ♯)';
    statusCls = 'tuner-status off-pitch';
  }

  if (dom.status) {
    if (lastUi.status !== statusText) {
      dom.status.textContent = statusText;
      lastUi.status = statusText;
    }
    if (lastUi.statusCls !== statusCls) {
      dom.status.className = statusCls;
      lastUi.statusCls = statusCls;
    }
  }

  if (target) {
    const prefix = target.isLocked ? '🔒 ' : '';
    const badgeText = `${prefix}String ${target.str} • ${target.note} (${target.freq.toFixed(1)} Hz)`;
    if (dom.badge && lastUi.badge !== badgeText) {
      dom.badge.textContent = badgeText;
      lastUi.badge = badgeText;
    }
    highlightDetectedString(target.str, inTune);
  } else {
    const badgeText = `Chromatic • A4 ${tunerState.a4} Hz`;
    if (dom.badge && lastUi.badge !== badgeText) {
      dom.badge.textContent = badgeText;
      lastUi.badge = badgeText;
    }
    clearStringHighlights();
  }
}

function analyzeLoop(ts) {
  if (!tunerState.running) return;

  if (ts - tunerState.lastAnalyzeTs >= 36) {
    tunerState.lastAnalyzeTs = ts;
    tunerState.analyser.getFloatTimeDomainData(tunerState.buffer);
    const freq = detectPitchYIN(tunerState.buffer, tunerState.audioCtx.sampleRate);

    if (freq) {
      tunerState.lastSignalTs = ts;
      updatePitchUI(freq, ts);
    } else if (tunerState.lastSignalTs && ts - tunerState.lastSignalTs > 1600) {
      resetPitchTracking();
      resetTunerDisplay();
    }
  }

  tunerState.rafId = requestAnimationFrame(analyzeLoop);
}

export function setTunerPreset(presetKey, options = {}) {
  const { silent = false } = options;
  if (!TUNING_PRESETS[presetKey]) return false;

  tunerState.presetKey = presetKey;
  tunerState.lockedStr = null;
  resetPitchTracking();
  saveTunerPrefs();

  if (dom.presetSelect) {
    dom.presetSelect.value = presetKey;
  }

  renderHeadstock();
  resetTunerDisplay();

  if (!silent) {
    tunerState.onToast(`Tuner set to ${TUNING_PRESETS[presetKey].label}`);
  }
  return true;
}

export async function startTuner() {
  if (tunerState.running) return true;
  const mySeq = ++tunerState.startSeq;

  if (!navigator.mediaDevices?.getUserMedia) {
    tunerState.onToast('Microphone access requires HTTPS or a supported browser');
    resetTunerDisplay('Microphone unavailable in this browser');
    return false;
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    tunerState.onToast('Web Audio is not supported in this browser');
    resetTunerDisplay('Audio engine unavailable');
    return false;
  }

  // Create and unlock AudioContext synchronously inside user gesture for iOS Safari compatibility
  let audioCtx = null;
  try {
    audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  } catch (err) {
    console.warn('Tuner AudioContext error:', err);
    tunerState.onToast('Could not initialize audio engine');
    return false;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    if (mySeq !== tunerState.startSeq) {
      stream.getTracks().forEach(t => t.stop());
      audioCtx.close().catch(() => {});
      return false;
    }

    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    if (mySeq !== tunerState.startSeq) {
      stream.getTracks().forEach(t => t.stop());
      audioCtx.close().catch(() => {});
      return false;
    }

    const source = audioCtx.createMediaStreamSource(stream);

    // Bandpass pre-filter: strip 50 Hz hum & high-frequency overtones while keeping Drop D (73.4 Hz) strong
    const highpass = audioCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 58;
    highpass.Q.value = 0.7;

    const lowpass = audioCtx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1050;
    lowpass.Q.value = 0.7;

    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(analyser);

    tunerState.stream = stream;
    tunerState.audioCtx = audioCtx;
    tunerState.highpass = highpass;
    tunerState.lowpass = lowpass;
    tunerState.analyser = analyser;
    tunerState.buffer = new Float32Array(analyser.fftSize);
    tunerState.yinBuf = new Float32Array(Math.floor(analyser.fftSize / 2) + 2);
    tunerState.running = true;
    tunerState.lastAnalyzeTs = 0;
    resetPitchTracking();

    updateToggleButton();
    resetTunerDisplay();
    tunerState.onWakeLockChange(true);
    tunerState.rafId = requestAnimationFrame(analyzeLoop);
    return true;
  } catch (err) {
    audioCtx.close().catch(() => {});
    console.warn('Tuner mic error:', err);
    const msg = err?.name === 'NotAllowedError'
      ? 'Microphone permission denied'
      : 'Could not access microphone';
    tunerState.onToast(msg);
    resetTunerDisplay(msg);
    return false;
  }
}

export function stopTuner() {
  tunerState.startSeq++;

  if (!tunerState.running) return;
  tunerState.running = false;

  if (tunerState.rafId) {
    cancelAnimationFrame(tunerState.rafId);
    tunerState.rafId = null;
  }
  try {
    tunerState.highpass?.disconnect();
    tunerState.lowpass?.disconnect();
  } catch {}
  tunerState.highpass = null;
  tunerState.lowpass = null;

  if (tunerState.stream) {
    tunerState.stream.getTracks().forEach(t => t.stop());
    tunerState.stream = null;
  }
  if (tunerState.audioCtx) {
    tunerState.audioCtx.close().catch(() => {});
    tunerState.audioCtx = null;
  }
  tunerState.analyser = null;
  tunerState.buffer = null;
  tunerState.yinBuf = null;
  resetPitchTracking();

  updateToggleButton();
  resetTunerDisplay();
  tunerState.onWakeLockChange(false);
}

export function isTunerRunning() {
  return tunerState.running;
}

export function initTuner({ onToast, onWakeLockChange } = {}) {
  if (onToast) tunerState.onToast = onToast;
  if (onWakeLockChange) tunerState.onWakeLockChange = onWakeLockChange;
  if (tunerState.initialized) return;
  tunerState.initialized = true;

  cacheDomRefs();
  loadTunerPrefs();

  if (dom.presetSelect) {
    dom.presetSelect.value = tunerState.presetKey;
  }
  if (dom.calibSelect) {
    dom.calibSelect.value = String(tunerState.a4);
  }

  renderHeadstock();
  resetTunerDisplay();
  updateToggleButton();

  dom.presetSelect?.addEventListener('change', e => {
    e.currentTarget.blur();
    setTunerPreset(e.target.value, { silent: true });
  });

  dom.calibSelect?.addEventListener('change', e => {
    e.currentTarget.blur();
    const nextA4 = Number(e.target.value);
    if (![432, 440, 442, 444].includes(nextA4)) return;
    tunerState.a4 = nextA4;
    saveTunerPrefs();
    renderHeadstock();
    resetTunerDisplay();
    tunerState.onToast(`Calibration set to A4 = ${nextA4} Hz`);
  });

  dom.lockBtn?.addEventListener('click', e => {
    e.currentTarget.blur();
    if (tunerState.lockedStr !== null) {
      applyStringLock(null);
      tunerState.onToast('Auto string detect enabled');
    } else {
      const targetStr = tunerState.lastMatchedStr || 6;
      applyStringLock(targetStr);
      const s = getLockedStringObj();
      tunerState.onToast(`Locked String ${targetStr} (${s?.note || ''})`);
    }
  });

  dom.toggleBtn?.addEventListener('click', e => {
    e.currentTarget.blur();
    if (tunerState.running) stopTuner();
    else startTuner();
  });

  dom.stringsRow?.addEventListener('click', e => {
    const btn = e.target.closest('[data-tuner-str]');
    if (!btn) return;
    btn.blur();

    const strNum = Number(btn.dataset.tunerStr);
    if (!Number.isFinite(strNum)) return;

    if (tunerState.lockedStr === strNum) {
      applyStringLock(null);
      tunerState.onToast('Auto string detect enabled');
    } else {
      applyStringLock(strNum);
      const s = getLockedStringObj();
      tunerState.onToast(`Locked String ${strNum} (${s?.note || ''})`);
    }
  });
}