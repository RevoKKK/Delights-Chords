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

  // Chord-by-chord + repeat-aware + pair catch-up & stuck-recovery state
  container: null,
  pitchOffset: 0,
  chordSteps: [], // [{ chordEl, lineEl, name, vec, pass, totalPasses }]
  uniqueTemplates: [], // [{ name, vec }]
  currentStepIdx: -1,
  activeLineEl: null,
  activeChordEl: null,
  lastAdvanceTs: 0,
  manualPauseUntil: 0,
  manualSyncTimer: null,
  candidateKey: '',
  candidateHits: 0,
  lastShownStatus: '',

  // Rolling detected-chord history for 2-chord pair catch-up & stuck recovery
  stableCandidateName: '',
  stableCandidateHits: 0,
  prevStableChord: '',
  lastStableChord: '',
  lastStableChangeTs: 0,
  playingSinceAdvanceMs: 0,
  lastActiveRmsTs: 0,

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
  const rawSuffix = (m[2] || '').trim();
  const suffix = rawSuffix.toLowerCase();
  const bassRaw = m[3] ? NOTE_INDEX[m[3]] : undefined;

  const vec = new Float32Array(12);
  vec[root] = 1.15;

  const isExplicitMajorM = /^M(?:$|7|9|11|13)/.test(rawSuffix);
  const isMinor = !isExplicitMajorM && (suffix.startsWith('m') || suffix.startsWith('-')) && !suffix.startsWith('maj');
  const isDim = suffix.includes('dim') || suffix.includes('°') || suffix.includes('ø') || suffix === 'o' || suffix === 'o7';
  const isHalfDim = suffix.includes('ø') || (isDim && (suffix.includes('b5') || suffix.includes('-5')));
  const isAug = suffix.includes('aug') || suffix.includes('+');
  const isSus2 = suffix.includes('sus2');
  const isSus4 = suffix.includes('sus4') || suffix === 'sus';
  const isPower = suffix === '5';
  const hasFlat5 = suffix.includes('b5') || suffix.includes('-5');
  const hasSharp5 = suffix.includes('#5');
  const fifthInterval = hasFlat5 ? 6 : (hasSharp5 ? 8 : 7);

  if (isPower) {
    vec[(root + fifthInterval) % 12] = 1.0;
  } else if (isDim) {
    vec[(root + 3) % 12] = 0.95;
    vec[(root + 6) % 12] = 0.95;
    if (isHalfDim) {
      vec[(root + 10) % 12] = 0.55;
    } else if (suffix.includes('7')) {
      vec[(root + 9) % 12] = 0.55;
    }
  } else if (isAug) {
    vec[(root + 4) % 12] = 0.95;
    vec[(root + 8) % 12] = 0.95;
  } else if (isSus2 && isSus4) {
    vec[(root + 2) % 12] = 0.85;
    vec[(root + 5) % 12] = 0.85;
    vec[(root + fifthInterval) % 12] = 0.95;
  } else if (isSus2) {
    vec[(root + 2) % 12] = 0.9;
    vec[(root + fifthInterval) % 12] = 0.95;
  } else if (isSus4) {
    vec[(root + 5) % 12] = 0.9;
    vec[(root + fifthInterval) % 12] = 0.95;
  } else if (isMinor) {
    vec[(root + 3) % 12] = 1.0;
    vec[(root + fifthInterval) % 12] = 0.95;
  } else {
    vec[(root + 4) % 12] = 1.0;
    vec[(root + fifthInterval) % 12] = 0.95;
  }

  const hasMaj7 = suffix.includes('maj7') || suffix.includes('Δ') || /^M7/.test(rawSuffix) || /mM7/.test(rawSuffix);
  if (hasMaj7) {
    vec[(root + 11) % 12] = Math.max(vec[(root + 11) % 12], 0.52);
  } else if (suffix.includes('7') && (!isDim || isHalfDim)) {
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

// Log-compressed chromagram so 3rds/5ths on 4-string chords (Dm, D) stay balanced against bass strings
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

  const dbFloor = Math.max(-84, maxDb - 30);
  const floorLin = Math.pow(10, (dbFloor - maxDb) / 20);
  const floorComp = Math.log1p(floorLin * 18);

  for (let k = minBin; k <= maxBin; k++) {
    const db = freqDb[k];
    if (db <= dbFloor) continue;

    const hz = k * binHz;
    const midi = 69 + 12 * Math.log2(hz / 440);
    const pc = ((Math.round(midi) % 12) + 12) % 12;

    // Weight fundamentals (80–580 Hz) higher than upper harmonics
    const bandWeight = hz <= 580 ? 1.0 : (hz <= 980 ? 0.65 : 0.35);
    const lin = Math.pow(10, (db - maxDb) / 20);
    const comp = Math.max(0, Math.log1p(lin * 18) - floorComp);
    chroma[pc] += comp * bandWeight;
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

function formatStepStatus(step) {
  if (!step) return '🎤 Listen…';
  return step.totalPasses > 1
    ? `🎸 ${step.name} (${step.pass}/${step.totalPasses})`
    : `🎸 ${step.name}`;
}

function emitStatus(text, state) {
  const key = `${state}:${text}`;
  if (audioState.lastShownStatus === key) return;
  audioState.lastShownStatus = key;
  audioState.onStatus({ text, state });
}

function resetChordTrackingHistory() {
  audioState.candidateKey = '';
  audioState.candidateHits = 0;
  audioState.stableCandidateName = '';
  audioState.stableCandidateHits = 0;
  audioState.prevStableChord = '';
  audioState.lastStableChord = '';
  audioState.lastStableChangeTs = 0;
  audioState.playingSinceAdvanceMs = 0;
  audioState.lastActiveRmsTs = 0;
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
  audioState.playingSinceAdvanceMs = 0;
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
  resetChordTrackingHistory();

  const steps = [];
  const templateMap = new Map();

  if (container) {
    const lineEls = container.querySelectorAll('.song-line');
    lineEls.forEach(lineEl => {
      const chordEls = lineEl.querySelectorAll('[data-chord]');
      if (!chordEls.length) return;

      const lineEntries = [];
      chordEls.forEach(chordEl => {
        const name = (chordEl.dataset.chord || '').trim();
        if (!name) return;

        let vec = templateMap.get(name);
        if (!vec) {
          vec = buildChordTemplate(name, audioState.pitchOffset);
          if (!vec) return;
          templateMap.set(name, vec);
        }
        lineEntries.push({ chordEl, lineEl, name, vec });
      });

      if (!lineEntries.length) return;

      // Expand repeat-marked bar progression lines (e.g. x2 / x4) into sequential passes
      const rawRepeat = Number(lineEl.dataset.barRepeat) || 1;
      const totalPasses = Math.max(1, Math.min(16, rawRepeat));
      for (let pass = 1; pass <= totalPasses; pass++) {
        for (const entry of lineEntries) {
          steps.push({
            ...entry,
            pass,
            totalPasses
          });
        }
      }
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

  if (audioState.mode !== 'chord' || !audioState.chordSteps.length) return;

  // Debounce DOM geometry reads so touch dragging stays silky smooth on long sheets
  if (audioState.manualSyncTimer) {
    clearTimeout(audioState.manualSyncTimer);
  }
  audioState.manualSyncTimer = setTimeout(() => {
    audioState.manualSyncTimer = null;
    if (!audioState.running || audioState.mode !== 'chord' || !audioState.chordSteps.length) return;
    resetChordTrackingHistory();
    syncStepIndexToViewport();
    setActiveStep(audioState.currentStepIdx, false);
    const step = audioState.chordSteps[audioState.currentStepIdx];
    if (step) emitStatus(formatStepStatus(step), 'listening');
  }, 180);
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
  const curStep = audioState.chordSteps[audioState.currentStepIdx] || null;
  let targetIdx = -1;

  if (chordEl) {
    // On a repeated bar line, keep current pass—or cycle pass if tapping the already-active chord
    if (curStep && curStep.lineEl === lineEl && curStep.totalPasses > 1) {
      const desiredPass = curStep.chordEl === chordEl
        ? (curStep.pass % curStep.totalPasses) + 1
        : curStep.pass;
      targetIdx = audioState.chordSteps.findIndex(s => s.chordEl === chordEl && s.pass === desiredPass);
    }
    if (targetIdx < 0) {
      targetIdx = audioState.chordSteps.findIndex(s => s.chordEl === chordEl);
    }
  }

  if (targetIdx < 0 && lineEl) {
    if (curStep && curStep.lineEl === lineEl && curStep.totalPasses > 1) {
      const nextPass = (curStep.pass % curStep.totalPasses) + 1;
      targetIdx = audioState.chordSteps.findIndex(s => s.lineEl === lineEl && s.pass === nextPass);
    }
    if (targetIdx < 0) {
      targetIdx = audioState.chordSteps.findIndex(s => s.lineEl === lineEl);
    }
  }

  if (targetIdx < 0) return false;

  if (audioState.manualSyncTimer) {
    clearTimeout(audioState.manualSyncTimer);
    audioState.manualSyncTimer = null;
  }

  resetChordTrackingHistory();
  audioState.lastAdvanceTs = performance.now();
  audioState.manualPauseUntil = performance.now() + 350;
  setActiveStep(targetIdx, false);
  emitStatus(formatStepStatus(audioState.chordSteps[targetIdx]), 'active-match');
  return true;
}

// Return only confident song-chord matches; ignore low-confidence noise to prevent status jitter
function getBestConfidentChord(chroma) {
  let bestScore = -1;
  let bestName = '';
  for (const t of audioState.uniqueTemplates) {
    const s = cosineSimilarity(chroma, t.vec);
    if (s > bestScore) {
      bestScore = s;
      bestName = t.name;
    }
  }
  return bestScore >= 0.68 ? bestName : '';
}

function recordStableChord(detectedName, ts) {
  if (!detectedName) {
    audioState.stableCandidateHits = Math.max(0, audioState.stableCandidateHits - 1);
    if (audioState.stableCandidateHits === 0) audioState.stableCandidateName = '';
    return;
  }

  if (audioState.stableCandidateName === detectedName) {
    audioState.stableCandidateHits++;
  } else {
    audioState.stableCandidateName = detectedName;
    audioState.stableCandidateHits = 1;
  }

  if (audioState.stableCandidateHits >= 2 && audioState.lastStableChord !== detectedName) {
    if (audioState.lastStableChord) {
      audioState.prevStableChord = audioState.lastStableChord;
    }
    audioState.lastStableChord = detectedName;
    audioState.lastStableChangeTs = ts;
  }
}

function processSoundFrame(ts, rms) {
  if (rms < audioState.noiseFloor * 1.4) {
    audioState.noiseFloor = audioState.noiseFloor * 0.96 + rms * 0.04;
  }
  const threshold = Math.max(0.016, Math.min(0.06, audioState.noiseFloor * 2.4));

  if (rms >= threshold) {
    audioState.lastLoudTs = ts;
    if (!audioState.soundActive) {
      audioState.soundActive = true;
      audioState.onSoundActivity(true);
      emitStatus('🎤 Playing', 'active-match');
    }
  } else if (audioState.soundActive && ts - audioState.lastLoudTs > 1150) {
    audioState.soundActive = false;
    audioState.onSoundActivity(false);
    emitStatus('🎤 Waiting', 'listening');
  }
}

function processChordFrame(ts, rms) {
  if (ts < audioState.manualPauseUntil) return;

  if (rms < 0.013) {
    audioState.lastActiveRmsTs = 0;
    audioState.candidateHits = Math.max(0, audioState.candidateHits - 1);
    if (audioState.candidateHits === 0) audioState.candidateKey = '';
    const cur = audioState.chordSteps[audioState.currentStepIdx];
    const idleLabel = cur && cur.totalPasses > 1
      ? `🎤 Listen (${cur.pass}/${cur.totalPasses})`
      : '🎤 Listen…';
    emitStatus(idleLabel, 'listening');
    return;
  }

  if (audioState.lastActiveRmsTs > 0) {
    const dt = ts - audioState.lastActiveRmsTs;
    if (dt > 0 && dt < 400) {
      audioState.playingSinceAdvanceMs += dt;
    }
  }
  audioState.lastActiveRmsTs = ts;

  audioState.analyser.getFloatFrequencyData(audioState.freqBuf);
  const chroma = computeChromagram(
    audioState.freqBuf,
    audioState.audioCtx.sampleRate,
    audioState.analyser.fftSize
  );
  if (!chroma) return;

  if (!audioState.chordSteps.length) return;

  const curIdx = Math.max(0, audioState.currentStepIdx);
  const curStep = audioState.chordSteps[curIdx];

  const detectedLabel = getBestConfidentChord(chroma);
  recordStableChord(detectedLabel, ts);

  if (detectedLabel) {
    const suffix = curStep && curStep.totalPasses > 1 ? ` (${curStep.pass}/${curStep.totalPasses})` : '';
    emitStatus(`🎸 ${detectedLabel}${suffix}`, 'listening');
  }

  const next1 = audioState.chordSteps[curIdx + 1];
  if (!next1) return;

  const curScore = cosineSimilarity(chroma, curStep.vec);
  const next1Score = cosineSimilarity(chroma, next1.vec);
  const elapsed = ts - audioState.lastAdvanceTs;
  const hasRecentTransition = Boolean(
    audioState.prevStableChord &&
    audioState.lastStableChord &&
    audioState.prevStableChord !== audioState.lastStableChord &&
    (ts - audioState.lastStableChangeTs) <= 6000
  );

  let chosenIdx = -1;
  let requiredHits = 3;

  // 1. Primary sequential check: next chord (+1)
  const sameAsCur = next1.name === curStep.name;
  if (!sameAsCur) {
    if (next1Score >= 0.70 && next1Score >= curScore + 0.04 && elapsed >= 280) {
      chosenIdx = curIdx + 1;
      requiredHits = 3;
    }
  } else if (next1Score >= 0.76 && elapsed >= 2000) {
    chosenIdx = curIdx + 1;
    requiredHits = 4;
  }

  // 2. Smart lookahead (+2, +3, +4) with 2-chord pair catch-up (handles e.g. C -> Dm -> C -> D)
  if (chosenIdx === -1) {
    const lookaheadRules = [
      { offset: 2, minMs: 600, pairMs: 450, minScore: 0.76, pairScore: 0.72, curMargin: 0.07, pairCurMargin: 0.04, n1Margin: 0.05, pairN1Margin: 0.02, hits: 4, pairHits: 3 },
      { offset: 3, minMs: 950, pairMs: 700, minScore: 0.78, pairScore: 0.73, curMargin: 0.08, pairCurMargin: 0.04, n1Margin: 0.05, pairN1Margin: 0.02, hits: 4, pairHits: 3 },
      { offset: 4, minMs: 1500, pairMs: 1050, minScore: 0.80, pairScore: 0.74, curMargin: 0.09, pairCurMargin: 0.05, n1Margin: 0.06, pairN1Margin: 0.03, hits: 5, pairHits: 4 }
    ];

    for (const rule of lookaheadRules) {
      const idx = curIdx + rule.offset;
      const cand = audioState.chordSteps[idx];
      if (!cand) break;

      const prevStep = audioState.chordSteps[idx - 1];
      const pairMatch = hasRecentTransition &&
        prevStep &&
        prevStep.name === audioState.prevStableChord &&
        cand.name === audioState.lastStableChord &&
        detectedLabel === cand.name;

      const candScore = cosineSimilarity(chroma, cand.vec);

      // Allow jumping to a step with the same name as curStep ONLY when confirmed by a recent pair transition
      if (cand.name === curStep.name) {
        if (pairMatch && elapsed >= rule.pairMs && candScore >= rule.pairScore) {
          chosenIdx = idx;
          requiredHits = rule.pairHits;
          break;
        }
        continue;
      }

      if (pairMatch) {
        if (
          elapsed >= rule.pairMs &&
          candScore >= rule.pairScore &&
          candScore >= curScore + rule.pairCurMargin &&
          candScore >= next1Score + rule.pairN1Margin
        ) {
          chosenIdx = idx;
          requiredHits = rule.pairHits;
          break;
        }
      } else if (
        elapsed >= rule.minMs &&
        candScore >= rule.minScore &&
        candScore >= curScore + rule.curMargin &&
        candScore >= next1Score + rule.n1Margin
      ) {
        chosenIdx = idx;
        requiredHits = rule.hits;
        break;
      }
    }
  }

  // 3. Stuck Auto-Recovery: if actively playing for ~5s without advancing, re-sync via A -> B pair in next 2..8 chords
  if (
    chosenIdx === -1 &&
    audioState.playingSinceAdvanceMs >= 4800 &&
    hasRecentTransition &&
    (ts - audioState.lastStableChangeTs) <= 4000
  ) {
    const maxIdx = Math.min(audioState.chordSteps.length - 1, curIdx + 8);
    for (let idx = curIdx + 2; idx <= maxIdx; idx++) {
      const cand = audioState.chordSteps[idx];
      const prevStep = audioState.chordSteps[idx - 1];
      if (
        prevStep &&
        prevStep.name === audioState.prevStableChord &&
        cand.name === audioState.lastStableChord &&
        detectedLabel === cand.name
      ) {
        const candScore = cosineSimilarity(chroma, cand.vec);
        if (candScore >= 0.72) {
          chosenIdx = idx;
          requiredHits = 3;
          break;
        }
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
      emitStatus(formatStepStatus(targetStep), 'active-match');
    }
  } else {
    // Decay gracefully on transient strum/pick noise instead of resetting progress to 0
    audioState.candidateHits = Math.max(0, audioState.candidateHits - 1);
    if (audioState.candidateHits === 0) {
      audioState.candidateKey = '';
    }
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

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    onToast('Web Audio is not supported in this browser');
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
    console.warn('AudioContext creation error:', err);
    onToast('Could not initialize audio engine');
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
      audioCtx.close().catch(() => {});
      return false;
    }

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
    audioState.lastShownStatus = '';
    resetChordTrackingHistory();

    if (activeMode !== requestedMode) {
      onModeChange(activeMode);
    }

    if (activeMode === 'chord') {
      syncStepIndexToViewport();
      setActiveStep(audioState.currentStepIdx, false);
      const cur = audioState.chordSteps[audioState.currentStepIdx];
      const startLabel = cur && cur.totalPasses > 1
        ? `🎤 Listen (${cur.pass}/${cur.totalPasses})`
        : '🎤 Listen…';
      emitStatus(startLabel, 'listening');
    } else {
      onSoundActivity(false);
      emitStatus('🎤 Waiting', 'listening');
    }

    onWakeLockChange(true);
    audioState.rafId = requestAnimationFrame(listenLoop);
    return true;
  } catch (err) {
    audioCtx.close().catch(() => {});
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

  if (audioState.manualSyncTimer) {
    clearTimeout(audioState.manualSyncTimer);
    audioState.manualSyncTimer = null;
  }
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
  audioState.lastShownStatus = '';
  resetChordTrackingHistory();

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