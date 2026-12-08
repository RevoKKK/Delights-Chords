import {
  isPlayableChord,
  cycleStrumSlot,
  remapStrumSteps,
  resolveStrumGrid,
  parseStrumSteps,
  serializeStrumSteps,
  getStrumPlaybackInfo,
  renderPracticeStrumGridHtml
} from './parser.js';

import {
  getChordPositions,
  renderChordSvg,
  renderUnknownChordSvg
} from './chords.js';

const STORAGE_PRACTICE_KEY = 'delights_chords_practice_v1';

const CHORD_PRESETS = [
  { id: 'open', label: 'Beginner Open', chords: ['G', 'C', 'D', 'Em'], bpm: 70 },
  { id: 'pop4', label: 'Pop 4-Chord', chords: ['C', 'G', 'Am', 'F'], bpm: 80 },
  { id: 'barre', label: 'Barre Builder', chords: ['F', 'Bm', 'C', 'G'], bpm: 65 },
  { id: 'minor', label: 'Minor Ballad', chords: ['Am', 'F', 'C', 'G'], bpm: 75 },
  { id: 'folk', label: 'Folk Classic', chords: ['D', 'A', 'G', 'Em'], bpm: 85 }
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

const pState = {
  initialized: false,
  drill: 'chords', // 'chords' | 'strum'
  running: false,
  runningDrill: null,

  // Chord Transitions state (display index kept separate from audio scheduler index)
  chords: ['G', 'C', 'D', 'Em'],
  chordBpm: 70,
  beatsPerChord: 4,
  chordClick: true,
  chordCountIn: false,
  displayChordIdx: 0,
  schedChordIdx: 0,
  schedChordBeat: 0,

  // Strumming Grooves state
  strumGrid: '8th',
  strumPattern: 'D- DU -U DU',
  strumBpm: 85,
  strumClick: true,
  strumCountIn: false,
  schedStrumSlotIdx: 0,

  // Count-in scheduler state
  countInStep: 0,
  countInTotal: 0,

  // Audio & visual scheduler
  audioCtx: null,
  masterGain: null,
  timerId: null,
  nextStepTime: 0,
  visualTimers: new Set(),
  lastActiveDotIdx: -1,
  lastActiveSlotIdx: -1,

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
    if (Array.isArray(saved.chords) && saved.chords.length >= 2) {
      const valid = saved.chords.filter(c => isPlayableChord(c)).slice(0, 8);
      if (valid.length >= 2) pState.chords = valid;
    }
    if (saved.chordBpm) pState.chordBpm = clampBpm(saved.chordBpm);
    if ([2, 4, 8].includes(Number(saved.beatsPerChord))) {
      pState.beatsPerChord = Number(saved.beatsPerChord);
    }
    if (typeof saved.chordClick === 'boolean') pState.chordClick = saved.chordClick;
    if (typeof saved.chordCountIn === 'boolean') pState.chordCountIn = saved.chordCountIn;

    if (['8th', '16th', '3/4', '6/8'].includes(saved.strumGrid)) pState.strumGrid = saved.strumGrid;
    if (typeof saved.strumPattern === 'string' && saved.strumPattern.trim()) {
      pState.strumPattern = saved.strumPattern.trim();
    }
    if (saved.strumBpm) pState.strumBpm = clampBpm(saved.strumBpm);
    if (typeof saved.strumClick === 'boolean') pState.strumClick = saved.strumClick;
    if (typeof saved.strumCountIn === 'boolean') pState.strumCountIn = saved.strumCountIn;
  } catch {}
}

function savePracticePrefs() {
  try {
    localStorage.setItem(STORAGE_PRACTICE_KEY, JSON.stringify({
      drill: pState.drill,
      chords: pState.chords,
      chordBpm: pState.chordBpm,
      beatsPerChord: pState.beatsPerChord,
      chordClick: pState.chordClick,
      chordCountIn: pState.chordCountIn,
      strumGrid: pState.strumGrid,
      strumPattern: pState.strumPattern,
      strumBpm: pState.strumBpm,
      strumClick: pState.strumClick,
      strumCountIn: pState.strumCountIn
    }));
  } catch {}
}

function clearVisualTimers() {
  for (const t of pState.visualTimers) clearTimeout(t);
  pState.visualTimers.clear();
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

function setChordReadout(text = '', isCountIn = false) {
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
  el.classList.toggle('is-countin', isCountIn);
}

function setStrumReadout(text, isCountIn = false) {
  const el = $('practiceStrumBeatReadout');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-countin', isCountIn);
}

function renderChordPresets() {
  const row = $('practiceChordPresets');
  if (!row) return;
  const curSig = pState.chords.join(',');
  row.innerHTML = CHORD_PRESETS.map(p => {
    const active = p.chords.join(',') === curSig ? ' active' : '';
    return `<button type="button" class="chip-btn${active}" data-chord-preset="${p.id}">${escapeHtml(p.label)}</button>`;
  }).join('');
}

function renderChordSequence() {
  const row = $('practiceChordSeq');
  if (!row) return;
  const canRemove = pState.chords.length > 2;
  const inCountIn = pState.running && pState.runningDrill === 'chords' && pState.countInStep < pState.countInTotal;
  row.innerHTML = pState.chords.map((c, idx) => {
    const isCurrent = pState.running && pState.runningDrill === 'chords' && !inCountIn && idx === pState.displayChordIdx;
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

function renderChordStage() {
  const list = pState.chords;
  if (!list.length) return;
  const currIdx = ((pState.displayChordIdx % list.length) + list.length) % list.length;
  const nextIdx = (currIdx + 1) % list.length;
  const currName = list[currIdx];
  const nextName = list[nextIdx];
  const leftHanded = Boolean(pState.getLeftHanded());

  const currTitle = $('practiceCurrChordName');
  const currBox = $('practiceCurrChordSvg');
  const nextTitle = $('practiceNextChordName');
  const nextBox = $('practiceNextChordSvg');

  if (currTitle) currTitle.textContent = currName;
  if (currBox) {
    const info = getChordPositions(currName);
    currBox.dataset.chord = currName;
    currBox.innerHTML = info.positions.length
      ? renderChordSvg(info.positions[0], { compact: false, leftHanded, width: 146, height: 162 })
      : renderUnknownChordSvg(currName, { compact: false, width: 146, height: 162 });
  }

  if (nextTitle) nextTitle.textContent = nextName;
  if (nextBox) {
    const info = getChordPositions(nextName);
    nextBox.dataset.chord = nextName;
    nextBox.innerHTML = info.positions.length
      ? renderChordSvg(info.positions[0], { compact: true, leftHanded, width: 96, height: 106 })
      : renderUnknownChordSvg(nextName, { compact: true, width: 96, height: 106 });
  }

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

  const strokeLabels = { down: 'Down ↓', up: 'Up ↑', mute: 'Mute ✕', rest: 'Rest ·' };
  setStrumReadout(`Beat ${label} • ${strokeLabels[strokeType] || 'Rest ·'}`, false);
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

function syncControlsUI() {
  if ($('practiceChordBpmVal')) $('practiceChordBpmVal').textContent = String(pState.chordBpm);
  if ($('practiceChordBpmSlider')) $('practiceChordBpmSlider').value = String(pState.chordBpm);
  if ($('practiceBeatsPerChord')) $('practiceBeatsPerChord').value = String(pState.beatsPerChord);
  if ($('practiceChordClickToggle')) $('practiceChordClickToggle').checked = pState.chordClick;
  if ($('practiceChordCountInToggle')) $('practiceChordCountInToggle').checked = pState.chordCountIn;

  if ($('practiceStrumBpmVal')) $('practiceStrumBpmVal').textContent = String(pState.strumBpm);
  if ($('practiceStrumBpmSlider')) $('practiceStrumBpmSlider').value = String(pState.strumBpm);
  if ($('practiceStrumGridSelect')) $('practiceStrumGridSelect').value = pState.strumGrid;
  if ($('practiceStrumClickToggle')) $('practiceStrumClickToggle').checked = pState.strumClick;
  if ($('practiceStrumCountInToggle')) $('practiceStrumCountInToggle').checked = pState.strumCountIn;

  updateToggleButtonsUI();
}

function updateToggleButtonsUI() {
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

  if (!pState.running) {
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
    } else {
      clearStrumPlayhead();
      setStrumReadout(`Count-In: ${stepNum} / ${totalSteps} • Get Ready`, true);
    }
  }, delayMs);
  pState.visualTimers.add(tId);
}

function scheduleChordStep(time, chordIdx, beatIdx) {
  const ctx = pState.audioCtx;
  if (!ctx) return;

  if (pState.chordClick) {
    const isAccent = beatIdx === 0;
    scheduleTone(time, {
      freq: isAccent ? 1320 : 880,
      peak: isAccent ? 0.72 : 0.48,
      duration: isAccent ? 0.048 : 0.036,
      type: isAccent ? 'triangle' : 'sine'
    });
  }

  const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
  const tId = setTimeout(() => {
    pState.visualTimers.delete(tId);
    if (!pState.running || pState.runningDrill !== 'chords') return;
    setChordReadout('', false);
    if (beatIdx === 0) {
      pState.displayChordIdx = chordIdx;
      renderChordStage();
    }
    flashChordBeatDot(beatIdx);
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
    while (pState.nextStepTime < now + lookaheadSec && scheduled < 8) {
      if (pState.countInStep < pState.countInTotal) {
        pState.countInStep++;
        scheduleCountInBeat(pState.nextStepTime, pState.countInStep, pState.countInTotal, 'chords');
        pState.nextStepTime += 60.0 / pState.chordBpm;
      } else {
        scheduleChordStep(pState.nextStepTime, pState.schedChordIdx, pState.schedChordBeat);
        pState.nextStepTime += 60.0 / pState.chordBpm;
        pState.schedChordBeat++;
        if (pState.schedChordBeat >= pState.beatsPerChord) {
          pState.schedChordBeat = 0;
          pState.schedChordIdx = (pState.schedChordIdx + 1) % Math.max(1, pState.chords.length);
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

function resyncActiveDrill(drill) {
  if (!pState.running || pState.runningDrill !== drill || !pState.audioCtx) return;

  clearVisualTimers();
  createMasterGain();
  pState.countInStep = 0;
  pState.countInTotal = 0;
  pState.nextStepTime = pState.audioCtx.currentTime + 0.05;

  if (drill === 'chords') {
    pState.displayChordIdx = 0;
    pState.schedChordIdx = 0;
    pState.schedChordBeat = 0;
    clearChordBeatDots();
    setChordReadout('', false);
    renderChordStage();
  } else {
    pState.schedStrumSlotIdx = 0;
    clearStrumPlayhead();
  }

  schedulerTick();
}

function getCountInBeats(drill) {
  if (drill === 'chords') {
    return pState.chordCountIn ? 4 : 0;
  }
  if (!pState.strumCountIn) return 0;
  if (pState.strumGrid === '3/4') return 3;
  if (pState.strumGrid === '6/8') return 6;
  return 4;
}

function startPractice(drill) {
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

  pState.running = true;
  pState.runningDrill = drill;
  pState.countInStep = 0;
  pState.countInTotal = getCountInBeats(drill);
  pState.nextStepTime = pState.audioCtx.currentTime + 0.04;

  if (drill === 'chords') {
    pState.displayChordIdx = 0;
    pState.schedChordIdx = 0;
    pState.schedChordBeat = 0;
    clearChordBeatDots();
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

export function stopPractice() {
  if (!pState.running) return;
  pState.running = false;
  pState.runningDrill = null;
  pState.countInStep = 0;
  pState.countInTotal = 0;

  if (pState.timerId) {
    clearInterval(pState.timerId);
    pState.timerId = null;
  }
  clearVisualTimers();
  releaseMasterGain();
  clearChordBeatDots();
  clearStrumPlayhead();

  if (pState.audioCtx && pState.audioCtx.state === 'running') {
    pState.audioCtx.suspend().catch(() => {});
  }

  renderChordSequence();
  updateToggleButtonsUI();
  pState.onWakeLockChange(false);
  pState.onStateChange({ running: false, drill: null });
}

export function isPracticeRunning() {
  return pState.running;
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
    pState.displayChordIdx = 0;
    pState.schedChordIdx = 0;
    pState.schedChordBeat = 0;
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

export function refreshPracticeView() {
  if (!pState.initialized) return;
  syncDrillTabsUI();
  syncControlsUI();
  renderChordPresets();
  renderChordBeatDots();
  renderChordStage();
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

  // Chord Transitions Presets
  $('practiceChordPresets')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-chord-preset]');
    if (!btn) return;
    btn.blur();
    const preset = CHORD_PRESETS.find(p => p.id === btn.dataset.chordPreset);
    if (!preset) return;
    pState.chords = [...preset.chords];
    pState.chordBpm = preset.bpm;
    pState.displayChordIdx = 0;
    pState.schedChordIdx = 0;
    pState.schedChordBeat = 0;
    savePracticePrefs();
    syncControlsUI();
    renderChordPresets();
    renderChordStage();
    resyncActiveDrill('chords');
  });

  // Remove chord from sequence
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
    pState.displayChordIdx = 0;
    pState.schedChordIdx = 0;
    pState.schedChordBeat = 0;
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
    input.value = '';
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

  // Tap or press Enter/Space on Current or Next chord diagram to inspect all voicings
  const bindChordPreviewOpen = el => {
    if (!el) return;
    el.addEventListener('click', () => {
      const name = el.dataset.chord;
      if (name) pState.onOpenChord(name);
    });
    el.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      const name = el.dataset.chord;
      if (name) pState.onOpenChord(name);
    });
  };
  bindChordPreviewOpen($('practiceCurrChordSvg'));
  bindChordPreviewOpen($('practiceNextChordSvg'));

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
    renderChordBeatDots();
    savePracticePrefs();
    resyncActiveDrill('chords');
  });

  $('practiceChordClickToggle')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.chordClick = e.target.checked;
    savePracticePrefs();
  });

  $('practiceChordCountInToggle')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.chordCountIn = e.target.checked;
    savePracticePrefs();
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

  $('practiceStrumClickToggle')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.strumClick = e.target.checked;
    savePracticePrefs();
  });

  $('practiceStrumCountInToggle')?.addEventListener('change', e => {
    e.currentTarget.blur();
    pState.strumCountIn = e.target.checked;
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