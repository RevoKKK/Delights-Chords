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

  // Chord-follow state
  container: null,
  pitchOffset: 0,
  lineTargets: [], // [{ el, chords: [{ name, vec }] }]
  uniqueTemplates: [], // [{ name, vec }]
  currentLineIdx: -1,
  activeLineEl: null,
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
  if (maxDb < -72) return null;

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

function clearActiveLineHighlight() {
  if (audioState.activeLineEl) {
    audioState.activeLineEl.classList.remove('audio-active');
    audioState.activeLineEl = null;
  }
}

function setActiveLine(idx, shouldScroll = true) {
  if (idx < 0 || idx >= audioState.lineTargets.length) return;
  clearActiveLineHighlight();

  const target = audioState.lineTargets[idx];
  audioState.currentLineIdx = idx;
  audioState.activeLineEl = target.el;
  target.el.classList.add('audio-active');

  if (shouldScroll) {
    const rect = target.el.getBoundingClientRect();
    const desiredTop = Math.round(window.innerHeight * 0.28);
    const delta = rect.top - desiredTop;
    if (Math.abs(delta) > 22) {
      window.scrollBy({ top: delta, behavior: 'smooth' });
    }
  }
}

function syncLineIndexToViewport() {
  if (!audioState.lineTargets.length) {
    audioState.currentLineIdx = -1;
    return;
  }
  const anchorY = window.innerHeight * 0.30;
  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < audioState.lineTargets.length; i++) {
    const rect = audioState.lineTargets[i].el.getBoundingClientRect();
    const dist = Math.abs(rect.top - anchorY);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  audioState.currentLineIdx = bestIdx;
}

export function refreshAudioScrollTargets(container = audioState.container, pitchOffset = audioState.pitchOffset) {
  audioState.container = container;
  audioState.pitchOffset = Number(pitchOffset) || 0;
  clearActiveLineHighlight();

  const targets = [];
  const templateMap = new Map();

  if (container) {
    const lineEls = container.querySelectorAll('.song-line');
    lineEls.forEach(el => {
      const chordEls = el.querySelectorAll('[data-chord]');
      if (!chordEls.length) return;

      const lineChords = [];
      const seenInLine = new Set();

      chordEls.forEach(cEl => {
        const name = (cEl.dataset.chord || '').trim();
        if (!name || seenInLine.has(name)) return;
        let vec = templateMap.get(name);
        if (!vec) {
          vec = buildChordTemplate(name, audioState.pitchOffset);
          if (!vec) return;
          templateMap.set(name, vec);
        }
        seenInLine.add(name);
        lineChords.push({ name, vec });
      });

      if (lineChords.length) {
        targets.push({ el, chords: lineChords });
      }
    });
  }

  audioState.lineTargets = targets;
  audioState.uniqueTemplates = Array.from(templateMap.entries()).map(([name, vec]) => ({ name, vec }));

  if (audioState.running && audioState.mode === 'chord' && targets.length) {
    syncLineIndexToViewport();
    setActiveLine(audioState.currentLineIdx, false);
  } else {
    audioState.currentLineIdx = -1;
  }
}

export function notifyAudioManualScroll() {
  if (!audioState.running) return;
  audioState.manualPauseUntil = performance.now() + 1400;
  if (audioState.mode === 'chord' && audioState.lineTargets.length) {
    syncLineIndexToViewport();
    setActiveLine(audioState.currentLineIdx, false);
  }
}

function scoreLineBestChord(lineTarget, chroma) {
  let bestScore = -1;
  let bestName = '';
  for (const ch of lineTarget.chords) {
    const s = cosineSimilarity(chroma, ch.vec);
    if (s > bestScore) {
      bestScore = s;
      bestName = ch.name;
    }
  }
  return { score: bestScore, name: bestName };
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
  if (bestScore >= 0.72) return bestName;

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

  if (rms < 0.015) {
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

  if (!audioState.lineTargets.length) return;

  const curIdx = Math.max(0, audioState.currentLineIdx);
  const curTarget = audioState.lineTargets[curIdx];
  const next1 = audioState.lineTargets[curIdx + 1];
  const next2 = audioState.lineTargets[curIdx + 2];

  if (!next1) return;

  const curMatch = scoreLineBestChord(curTarget, chroma);
  const next1Match = scoreLineBestChord(next1, chroma);
  const next2Match = next2 ? scoreLineBestChord(next2, chroma) : { score: -1, name: '' };

  const elapsed = ts - audioState.lastAdvanceTs;
  let candidateIdx = -1;
  let candidateName = '';

  // Prefer advancing to next1 when it clearly beats current line (or after dwell time on same chord)
  const sharesSameChord = curTarget.chords.some(c => c.name === next1Match.name);
  if (next1Match.score >= 0.77) {
    if (!sharesSameChord && next1Match.score >= curMatch.score + 0.05 && elapsed >= 950) {
      candidateIdx = curIdx + 1;
      candidateName = next1Match.name;
    } else if (sharesSameChord && elapsed >= 2800 && next1Match.score >= 0.82) {
      candidateIdx = curIdx + 1;
      candidateName = next1Match.name;
    }
  }

  // Allow skipping ahead by 1 line only on strong match
  if (
    candidateIdx === -1 &&
    next2 &&
    next2Match.score >= 0.83 &&
    next2Match.score >= curMatch.score + 0.09 &&
    next2Match.score >= next1Match.score + 0.05 &&
    elapsed >= 1500
  ) {
    candidateIdx = curIdx + 2;
    candidateName = next2Match.name;
  }

  if (candidateIdx !== -1) {
    const key = `${candidateIdx}:${candidateName}`;
    if (audioState.candidateKey === key) {
      audioState.candidateHits++;
    } else {
      audioState.candidateKey = key;
      audioState.candidateHits = 1;
    }

    // Confirm across 4 consecutive frames (~260 ms) to ignore transient strums/noise
    if (audioState.candidateHits >= 4) {
      audioState.candidateHits = 0;
      audioState.candidateKey = '';
      audioState.lastAdvanceTs = ts;
      setActiveLine(candidateIdx, true);
      audioState.onStatus({ text: `🎸 ${candidateName}`, state: 'active-match' });
    }
  } else {
    audioState.candidateHits = 0;
    audioState.candidateKey = '';
  }
}

function listenLoop(ts) {
  if (!audioState.running) return;

  const interval = audioState.mode === 'chord' ? 65 : 50;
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
  if (activeMode === 'chord' && audioState.lineTargets.length < 2) {
    onToast('No chord lines found — switched to Mic Sound mode');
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

    // If stopAudioScroll() or another start occurred while waiting for permission, release stream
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
    analyser.smoothingTimeConstant = activeMode === 'chord' ? 0.55 : 0.3;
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
      syncLineIndexToViewport();
      setActiveLine(audioState.currentLineIdx, false);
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
  audioState.currentLineIdx = -1;
  audioState.lastAdvanceTs = 0;
  audioState.candidateHits = 0;
  audioState.candidateKey = '';
  audioState.lastShownChord = '';

  clearActiveLineHighlight();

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