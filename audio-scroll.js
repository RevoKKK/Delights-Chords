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

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const audioState = {
  running: false,
  startSeq: 0,
  mode: null, // 'sound' | 'chord'
  audioCtx: null,
  stream: null,
  analyser: null,
  timeBuf: null,
  freqBuf: null,
  chromaBuf: new Float32Array(12),
  rafId: null,
  lastFrameTs: 0,

  // Sound-reactive state
  soundActive: false,
  lastLoudTs: 0,
  noiseFloor: 0.008,

  // Chord-by-chord + smart catch-up follow state
  container: null,
  pitchOffset: 0,
  chordSteps: [], // [{ chordEl, lineEl, name, vec }]
  uniqueTemplates: [], // [{ name, vec }]
  currentStepIdx: -1,
  activeLineEl: null,
  activeChordEl: null,
  lastAdvanceTs: 0,
  manualPauseUntil: 0,
  candidateKey: '',
  candidateHits: 0,
  lastShownChord: '',

  // Callbacks
  onSoundActivity: () => {},
  onModeChange: () => {},
  onStatus: () => {},
  onToast: () => {},
  onWakeLockChange: () => {}
};

function buildChordTemplate(chordName, pitchOffset = 0) {
  const clean = String(chordName || '').trim();
  const m = clean.match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
  if (!m) return null;

  const baseRoot = NOTE_INDEX[m[1]];
  if (baseRoot === undefined) return null;

  const root = ((baseRoot + pitchOffset) % 12 + 12) % 12;
  const suffix = (m[2] || '').trim().toLowerCase();
  const bassRaw = m[3] ? NOTE_INDEX[m[3]] : undefined;

  const vec = new Float32Array(12);
  vec[root] = 1.15;

  const isMinor = (suffix.startsWith('m') || suffix.startsWith('-')) && !suffix.startsWith('maj');
  const isDim = suffix.includes('dim') || suffix.includes('°') || suffix.includes('ø');
  const isAug = suffix.includes('aug') || suffix.includes('+');
  const isSus2 = suffix.includes('sus2');
  const isSus4 = suffix.includes('sus4') || suffix === 'sus';
  const isPower = suffix === '5';

  if (isPower) {
    vec[(root + 7) % 12] = 1.0;
  } else if (isDim) {
    vec[(root + 3) % 12] = 0.95;
    vec[(root + 6) % 12] = 0.95;
    if (suffix.includes('7')) vec[(root + (suffix.includes('b5') || suffix.includes('ø') ? 10 : 9)) % 12] = 0.55;
  } else if (isAug) {
    vec[(root + 4) % 12] = 0.95;
    vec[(root + 8) % 12] = 0.95;
  } else if (isSus2) {
    vec[(root + 2) % 12] = 0.9;
    vec[(root + 7) % 12] = 0.95;
  } else if (isSus4) {
    vec[(root + 5) % 12] = 0.9;
    vec[(root + 7) % 12] = 0.95;
  } else if (isMinor) {
    vec[(root + 3) % 12] = 1.0;
    vec[(root + 7) % 12] = 0.95;
  } else {
    vec[(root + 4) % 12] = 1.0;
    vec[(root + 7) % 12] = 0.95;
  }

  if (suffix.includes('maj7') || suffix.includes('Δ')) {
    vec[(root + 11) % 12] = Math.max(vec[(root + 11) % 12], 0.52);
  } else if (suffix.includes('7')) {
    vec[(root + 10) % 12] = Math.max(vec[(root + 10) % 12], 0.52);
  }

  if (suffix.includes('add9') || suffix.includes('9')) {
    vec[(root + 2) % 12] = Math.max(vec[(root + 2) % 12], 0.42);
  }
  if (suffix.includes('6')) {
    vec[(root + 9) % 12] = Math.max(vec[(root + 9) % 12], 0.45);
  }

  if (bassRaw !== undefined) {
    const bass = ((bassRaw + pitchOffset) % 12 + 12) % 12;
    vec[bass] = Math.max(vec[bass], 0.85);
  }

  // L2 normalize template
  let norm = 0;
  for (let i = 0; i < 12; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < 12; i++) vec[i] /= norm;

  return vec;
}

function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < 12; i++) dot += a[i] * b[i];
  return dot;
}

function computeChromagram(freqDb, sampleRate, fftSize) {
  const chroma = audioState.chromaBuf;
  chroma.fill(0);

  const binHz = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(75 / binHz));
  const maxBin = Math.min(freqDb.length - 1, Math.ceil(1400 / binHz));

  let maxDb = -120;
  for (let k = minBin; k <= maxBin; k++) {
    if (freqDb[k] > maxDb) maxDb = freqDb[k];
  }
  if (maxDb < -74) return null;

  const dbFloor = Math.max(-88, maxDb - 36);

  for (let k = minBin; k <= maxBin; k++) {
    const db = freqDb[k];
    if (db <= dbFloor) continue;

    const hz = k * binHz;
    const midi = 69 + 12 * Math.log2(hz / 440);
    const pc = ((Math.round(midi) % 12) + 12) % 12;

    // Weight fundamentals (80–550 Hz) higher than upper harmonics
    const bandWeight = hz <= 550 ? 1.0 : (hz <= 950 ? 0.65 : 0.35);
    const mag = Math.pow(10, (db - dbFloor) / 20);
    chroma[pc] += mag * bandWeight;
  }

  let norm = 0;
  for (let i = 0; i < 12; i++) norm += chroma[i] * chroma[i];
  norm = Math.sqrt(norm);
  if (norm < 1e-5) return null;

  for (let i = 0; i < 12; i++) chroma[i] /= norm;
  return chroma;
}

function computeRms(timeBuf) {
  let sum = 0;
  for (let i = 0; i < timeBuf.length; i++) {
    sum += timeBuf[i] * timeBuf[i];
  }
  return Math.sqrt(sum / timeBuf.length);
}

function clearActiveHighlights() {
  if (audioState.activeLineEl) {
    audioState.activeLineEl.classList.remove('audio-active');
    audioState.activeLineEl = null;
  }
  if (audioState.activeChordEl) {
    audioState.activeChordEl.classList.remove('audio-chord-active');
    audioState.activeChordEl = null;
  }
}

function setActiveStep(idx, shouldScroll = true) {
  if (idx < 0 || idx >= audioState.chordSteps.length) return;
  const prevLineEl = audioState.activeLineEl;
  clearActiveHighlights();

  const step = audioState.chordSteps[idx];
  audioState.currentStepIdx = idx;
  audioState.activeLineEl = step.lineEl;
  audioState.activeChordEl = step.chordEl;
  step.lineEl.classList.add('audio-active');
  step.chordEl.classList.add('audio-chord-active');

  if (shouldScroll && step.lineEl !== prevLineEl) {
    const rect = step.lineEl.getBoundingClientRect();
    const desiredTop = Math.round(window.innerHeight * 0.28);
    const delta = rect.top - desiredTop;
    if (Math.abs(delta) > 22) {
      window.scrollBy({ top: delta, behavior: 'smooth' });
    }
  }
}

function syncStepIndexToViewport() {
  if (!audioState.chordSteps.length) {
    audioState.currentStepIdx = -1;
    return;
  }
  const anchorY = window.innerHeight * 0.30;
  let bestIdx = 0;
  let bestDist = Infinity;
  let seenLine = null;

  for (let i = 0; i < audioState.chordSteps.length; i++) {
    const lineEl = audioState.chordSteps[i].lineEl;
    if (lineEl === seenLine) continue;
    seenLine = lineEl;

    const rect = lineEl.getBoundingClientRect();
    const dist = Math.abs(rect.top - anchorY);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  audioState.currentStepIdx = bestIdx;
}

export function refreshAudioScrollTargets(container = audioState.container, pitchOffset = audioState.pitchOffset) {
  audioState.container = container;
  audioState.pitchOffset = Number(pitchOffset) || 0;
  clearActiveHighlights();

  const steps = [];
  const templateMap = new Map();

  if (container) {
    const lineEls = container.querySelectorAll('.song-line');
    lineEls.forEach(lineEl => {
      const chordEls = lineEl.querySelectorAll('[data-chord]');
      chordEls.forEach(chordEl => {
        const name = (chordEl.dataset.chord || '').trim();
        if (!name) return;

        let vec = templateMap.get(name);
        if (!vec) {
          vec = buildChordTemplate(name, audioState.pitchOffset);
          if (!vec) return;
          templateMap.set(name, vec);
        }
        steps.push({ chordEl, lineEl, name, vec });
      });
    });
  }

  audioState.chordSteps = steps;
  audioState.uniqueTemplates = Array.from(templateMap.entries()).map(([name, vec]) => ({ name, vec }));

  if (audioState.running && audioState.mode === 'chord' && steps.length) {
    syncStepIndexToViewport();
    setActiveStep(audioState.currentStepIdx, false);
  } else {
    audioState.currentStepIdx = -1;
  }
}

export function notifyAudioManualScroll() {
  if (!audioState.running) return;
  audioState.manualPauseUntil = performance.now() + 1200;
  if (audioState.mode === 'chord' && audioState.chordSteps.length) {
    syncStepIndexToViewport();
    setActiveStep(audioState.currentStepIdx, false);
  }
}

// Tap-to-Sync: jump immediately to the tapped chord or lyric line while in Mic Chord mode
export function syncAudioScrollToElement(targetEl) {
  if (!audioState.running || audioState.mode !== 'chord' || !audioState.chordSteps.length || !targetEl) {
    return false;
  }

  const el = targetEl instanceof Element ? targetEl : targetEl.parentElement;
  if (!el) return false;

  const chordEl = el.closest('[data-chord]');
  const lineEl = el.closest('.song-line');
  let targetIdx = -1;

  if (chordEl) {
    targetIdx = audioState.chordSteps.findIndex(s => s.chordEl === chordEl);
  }
  if (targetIdx < 0 && lineEl) {
    targetIdx = audioState.chordSteps.findIndex(s => s.lineEl === lineEl);
  }
  if (targetIdx < 0) return false;

  audioState.candidateHits = 0;
  audioState.candidateKey = '';
  audioState.lastAdvanceTs = performance.now();
  audioState.manualPauseUntil = performance.now() + 400;
  setActiveStep(targetIdx, false);
  audioState.onStatus({ text: `🎸 ${audioState.chordSteps[targetIdx].name}`, state: 'active-match' });
  return true;
}

function getBestOverallChord(chroma) {
  let bestScore = -1;
  let bestName = '';
  for (const t of audioState.uniqueTemplates) {
    const s = cosineSimilarity(chroma, t.vec);
    if (s > bestScore) {
      bestScore = s;
      bestName = t.name;
    }
  }
  if (bestScore >= 0.70) return bestName;

  // Fallback to strongest pitch class name
  let maxPc = 0;
  for (let i = 1; i < 12; i++) {
    if (chroma[i] > chroma[maxPc]) maxPc = i;
  }
  return NOTE_NAMES[maxPc];
}

function processSoundFrame(ts, rms) {
  // Slowly track ambient background noise floor when quiet
  if (rms < audioState.noiseFloor * 1.4) {
    audioState.noiseFloor = audioState.noiseFloor * 0.96 + rms * 0.04;
  }
  const threshold = Math.max(0.016, Math.min(0.06, audioState.noiseFloor * 2.4));

  if (rms >= threshold) {
    audioState.lastLoudTs = ts;
    if (!audioState.soundActive) {
      audioState.soundActive = true;
      audioState.onSoundActivity(true);
      audioState.onStatus({ text: '🎤 Playing', state: 'active-match' });
    }
  } else if (audioState.soundActive && ts - audioState.lastLoudTs > 1150) {
    audioState.soundActive = false;
    audioState.onSoundActivity(false);
    audioState.onStatus({ text: '🎤 Waiting', state: 'listening' });
  }
}

function processChordFrame(ts, rms) {
  if (ts < audioState.manualPauseUntil) return;

  if (rms < 0.013) {
    audioState.candidateHits = 0;
    if (audioState.lastShownChord) {
      audioState.lastShownChord = '';
      audioState.onStatus({ text: '🎤 Listen…', state: 'listening' });
    }
    return;
  }

  audioState.analyser.getFloatFrequencyData(audioState.freqBuf);
  const chroma = computeChromagram(
    audioState.freqBuf,
    audioState.audioCtx.sampleRate,
    audioState.analyser.fftSize
  );
  if (!chroma) return;

  const detectedLabel = getBestOverallChord(chroma);
  if (detectedLabel !== audioState.lastShownChord) {
    audioState.lastShownChord = detectedLabel;
    audioState.onStatus({ text: `🎸 ${detectedLabel}`, state: 'listening' });
  }

  if (!audioState.chordSteps.length) return;

  const curIdx = Math.max(0, audioState.currentStepIdx);
  const curStep = audioState.chordSteps[curIdx];
  const next1 = audioState.chordSteps[curIdx + 1];
  if (!next1) return;

  const curScore = cosineSimilarity(chroma, curStep.vec);
  const next1Score = cosineSimilarity(chroma, next1.vec);
  const elapsed = ts - audioState.lastAdvanceTs;

  let chosenIdx = -1;
  let requiredHits = 3;

  // 1. Primary sequential check: next chord (+1)
  const sameAsCur = next1.name === curStep.name;
  if (!sameAsCur) {
    if (next1Score >= 0.72 && next1Score >= curScore + 0.04 && elapsed >= 300) {
      chosenIdx = curIdx + 1;
      requiredHits = 3;
    }
  } else if (next1Score >= 0.78 && elapsed >= 2200) {
    chosenIdx = curIdx + 1;
    requiredHits = 4;
  }

  // 2. Smart catch-up lookahead (+2 or +3) if a fast chord was missed
  // Never jump over a chord into another chord with the same name as curStep
  if (chosenIdx === -1) {
    const next2 = audioState.chordSteps[curIdx + 2];
    if (next2 && next2.name !== curStep.name && elapsed >= 650) {
      const next2Score = cosineSimilarity(chroma, next2.vec);
      if (next2Score >= 0.78 && next2Score >= curScore + 0.08 && next2Score >= next1Score + 0.06) {
        chosenIdx = curIdx + 2;
        requiredHits = 4;
      }
    }
  }

  if (chosenIdx === -1) {
    const next3 = audioState.chordSteps[curIdx + 3];
    if (next3 && next3.name !== curStep.name && elapsed >= 1100) {
      const next3Score = cosineSimilarity(chroma, next3.vec);
      if (next3Score >= 0.81 && next3Score >= curScore + 0.10 && next3Score >= next1Score + 0.08) {
        chosenIdx = curIdx + 3;
        requiredHits = 5;
      }
    }
  }

  if (chosenIdx !== -1) {
    const targetStep = audioState.chordSteps[chosenIdx];
    const key = `${chosenIdx}:${targetStep.name}`;
    if (audioState.candidateKey === key) {
      audioState.candidateHits++;
    } else {
      audioState.candidateKey = key;
      audioState.candidateHits = 1;
    }

    if (audioState.candidateHits >= requiredHits) {
      audioState.candidateHits = 0;
      audioState.candidateKey = '';
      audioState.lastAdvanceTs = ts;
      setActiveStep(chosenIdx, true);
      audioState.onStatus({ text: `🎸 ${targetStep.name}`, state: 'active-match' });
    }
  } else {
    audioState.candidateHits = 0;
    audioState.candidateKey = '';
  }
}

function listenLoop(ts) {
  if (!audioState.running) return;

  const interval = audioState.mode === 'chord' ? 55 : 50;
  if (ts - audioState.lastFrameTs >= interval) {
    audioState.lastFrameTs = ts;
    audioState.analyser.getFloatTimeDomainData(audioState.timeBuf);
    const rms = computeRms(audioState.timeBuf);

    if (audioState.mode === 'sound') {
      processSoundFrame(ts, rms);
    } else {
      processChordFrame(ts, rms);
    }
  }

  audioState.rafId = requestAnimationFrame(listenLoop);
}

export async function startAudioScroll({
  mode = 'sound',
  container = null,
  pitchOffset = 0,
  onSoundActivity = () => {},
  onModeChange = () => {},
  onStatus = () => {},
  onToast = () => {},
  onWakeLockChange = () => {}
} = {}) {
  stopAudioScroll();
  const mySeq = ++audioState.startSeq;

  if (!navigator.mediaDevices?.getUserMedia) {
    onToast('Microphone access requires HTTPS or a supported browser');
    return false;
  }

  audioState.onSoundActivity = onSoundActivity;
  audioState.onModeChange = onModeChange;
  audioState.onStatus = onStatus;
  audioState.onToast = onToast;
  audioState.onWakeLockChange = onWakeLockChange;

  const requestedMode = mode === 'chord' ? 'chord' : 'sound';
  let activeMode = requestedMode;

  refreshAudioScrollTargets(container, pitchOffset);
  if (activeMode === 'chord' && audioState.chordSteps.length < 2) {
    onToast('Not enough chords found — switched to Mic Sound mode');
    activeMode = 'sound';
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    if (mySeq !== audioState.startSeq) {
      stream.getTracks().forEach(t => t.stop());
      return false;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    if (mySeq !== audioState.startSeq) {
      stream.getTracks().forEach(t => t.stop());
      audioCtx.close().catch(() => {});
      return false;
    }

    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = activeMode === 'chord' ? 8192 : 2048;
    analyser.smoothingTimeConstant = activeMode === 'chord' ? 0.50 : 0.3;
    source.connect(analyser);

    audioState.stream = stream;
    audioState.audioCtx = audioCtx;
    audioState.analyser = analyser;
    audioState.timeBuf = new Float32Array(analyser.fftSize);
    audioState.freqBuf = new Float32Array(analyser.frequencyBinCount);
    audioState.mode = activeMode;
    audioState.running = true;
    audioState.lastFrameTs = 0;
    audioState.soundActive = false;
    audioState.lastLoudTs = 0;
    audioState.noiseFloor = 0.008;
    audioState.lastAdvanceTs = performance.now();
    audioState.manualPauseUntil = 0;
    audioState.candidateKey = '';
    audioState.candidateHits = 0;
    audioState.lastShownChord = '';

    if (activeMode !== requestedMode) {
      onModeChange(activeMode);
    }

    if (activeMode === 'chord') {
      syncStepIndexToViewport();
      setActiveStep(audioState.currentStepIdx, false);
      onStatus({ text: '🎤 Listen…', state: 'listening' });
    } else {
      onSoundActivity(false);
      onStatus({ text: '🎤 Waiting', state: 'listening' });
    }

    onWakeLockChange(true);
    audioState.rafId = requestAnimationFrame(listenLoop);
    return true;
  } catch (err) {
    console.warn('Audio-scroll mic error:', err);
    const msg = err?.name === 'NotAllowedError'
      ? 'Microphone permission denied'
      : 'Could not access microphone';
    onToast(msg);
    stopAudioScroll();
    return false;
  }
}

export function stopAudioScroll() {
  audioState.startSeq++;

  if (audioState.rafId) {
    cancelAnimationFrame(audioState.rafId);
    audioState.rafId = null;
  }
  if (audioState.stream) {
    audioState.stream.getTracks().forEach(t => t.stop());
    audioState.stream = null;
  }
  if (audioState.audioCtx) {
    audioState.audioCtx.close().catch(() => {});
    audioState.audioCtx = null;
  }

  const wasRunning = audioState.running;
  audioState.running = false;
  audioState.mode = null;
  audioState.analyser = null;
  audioState.timeBuf = null;
  audioState.freqBuf = null;
  audioState.soundActive = false;
  audioState.currentStepIdx = -1;
  audioState.lastAdvanceTs = 0;
  audioState.candidateHits = 0;
  audioState.candidateKey = '';
  audioState.lastShownChord = '';

  clearActiveHighlights();

  if (wasRunning) {
    audioState.onSoundActivity(false);
    audioState.onStatus({ text: '', state: 'hidden' });
    audioState.onWakeLockChange(false);
  }
}

export function isAudioScrollRunning() {
  return audioState.running;
}

export function getAudioScrollMode() {
  return audioState.mode;
}