const STORAGE_METRO_KEY = 'delights_chords_metro_v1';

const $ = id => document.getElementById(id);

const dom = {
  beatsRow: null,
  beatDots: [],
  bpmVal: null,
  bpmSlider: null,
  tempoName: null,
  presets: null,
  presetBtns: [],
  timeSig: null,
  subdiv: null,
  accentToggle: null,
  accentLabel: null,
  volumeSlider: null,
  toggleBtn: null,
  tapBtn: null
};

const metroState = {
  initialized: false,
  running: false,
  bpm: 100,
  beatsPerBar: 4,
  subdiv: 1, // 1 = quarter, 2 = eighth, 3 = triplet, 4 = sixteenth
  accentFirst: true,
  volume: 0.8,

  audioCtx: null,
  masterGain: null,
  timerId: null,
  nextNoteTime: 0,
  currentStep: 0, // 0 .. (beatsPerBar * subdiv - 1)
  lastActiveDotIdx: -1,
  visualTimers: new Set(),
  tapTimes: [],
  onWakeLockChange: () => {},
  onStateChange: () => {},
  onBeat: () => {}
};

function cacheDomRefs() {
  dom.beatsRow = $('metroBeatsRow');
  dom.bpmVal = $('metroBpmVal');
  dom.bpmSlider = $('metroBpmSlider');
  dom.tempoName = $('metroTempoName');
  dom.presets = $('metroPresets');
  dom.presetBtns = dom.presets ? Array.from(dom.presets.querySelectorAll('[data-bpm]')) : [];
  dom.timeSig = $('metroTimeSig');
  dom.subdiv = $('metroSubdiv');
  dom.accentToggle = $('metroAccentToggle');
  dom.accentLabel = $('metroAccentLabel');
  dom.volumeSlider = $('metroVolumeSlider');
  dom.toggleBtn = $('btnMetroToggle');
  dom.tapBtn = $('btnMetroTap');
}

function clampBpm(val) {
  return Math.max(30, Math.min(240, Math.round(Number(val) || 100)));
}

function parseBeatsPerBar(timeSig) {
  if (typeof timeSig === 'string' && timeSig.includes('/')) {
    const num = Number(timeSig.split('/')[0]);
    if ([1, 2, 3, 4, 6].includes(num)) return num;
  }
  const num = Number(timeSig);
  return [1, 2, 3, 4, 6].includes(num) ? num : 4;
}

function getTempoLabel(bpm) {
  if (bpm < 60) return 'Largo';
  if (bpm < 76) return 'Adagio';
  if (bpm < 96) return 'Andante';
  if (bpm < 116) return 'Moderato';
  if (bpm < 140) return 'Allegro';
  if (bpm < 172) return 'Vivace';
  return 'Presto';
}

function notifyStateChange() {
  metroState.onStateChange({
    running: metroState.running,
    bpm: metroState.bpm,
    beatsPerBar: metroState.beatsPerBar
  });
}

function loadMetroPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_METRO_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.bpm) metroState.bpm = clampBpm(saved.bpm);
    if ([1, 2, 3, 4, 6].includes(Number(saved.beatsPerBar))) {
      metroState.beatsPerBar = Number(saved.beatsPerBar);
    }
    if ([1, 2, 3, 4].includes(Number(saved.subdiv))) {
      metroState.subdiv = Number(saved.subdiv);
    }
    if (typeof saved.accentFirst === 'boolean') {
      metroState.accentFirst = saved.accentFirst;
    }
    if (Number.isFinite(Number(saved.volume))) {
      metroState.volume = Math.max(0.1, Math.min(1, Number(saved.volume)));
    }
  } catch {}
}

function saveMetroPrefs() {
  try {
    localStorage.setItem(STORAGE_METRO_KEY, JSON.stringify({
      bpm: metroState.bpm,
      beatsPerBar: metroState.beatsPerBar,
      subdiv: metroState.subdiv,
      accentFirst: metroState.accentFirst,
      volume: metroState.volume
    }));
  } catch {}
}

function updateAccentLabelUI() {
  if (!dom.accentLabel) return;
  dom.accentLabel.textContent = metroState.beatsPerBar === 6
    ? 'Accent Beats 1 & 4'
    : 'Accent Beat 1';
}

function renderBeatDots() {
  const row = dom.beatsRow;
  if (!row) return;
  const dots = [];
  for (let i = 0; i < metroState.beatsPerBar; i++) {
    let cls = 'metro-beat-dot';
    if (metroState.accentFirst) {
      if (i === 0) cls += ' accent-beat';
      else if (metroState.beatsPerBar === 6 && i === 3) cls += ' secondary-accent';
    }
    dots.push(`<span class="${cls}" data-beat-idx="${i}"></span>`);
  }
  row.innerHTML = dots.join('');
  dom.beatDots = Array.from(row.children);
  metroState.lastActiveDotIdx = -1;
}

function clearVisualDots() {
  for (const t of metroState.visualTimers) {
    clearTimeout(t);
  }
  metroState.visualTimers.clear();
  for (const dot of dom.beatDots) {
    dot.classList.remove('active');
  }
  metroState.lastActiveDotIdx = -1;
}

function flashBeatDot(beatIdx) {
  if (document.hidden || !dom.beatDots.length) return;
  if (metroState.lastActiveDotIdx >= 0 && dom.beatDots[metroState.lastActiveDotIdx]) {
    dom.beatDots[metroState.lastActiveDotIdx].classList.remove('active');
  }
  if (dom.beatDots[beatIdx]) {
    dom.beatDots[beatIdx].classList.add('active');
    metroState.lastActiveDotIdx = beatIdx;
  } else {
    metroState.lastActiveDotIdx = -1;
  }
}

function syncBpmUI() {
  const bpm = metroState.bpm;
  if (dom.bpmVal) dom.bpmVal.textContent = String(bpm);
  if (dom.bpmSlider) dom.bpmSlider.value = String(bpm);
  if (dom.tempoName) dom.tempoName.textContent = getTempoLabel(bpm);

  for (const btn of dom.presetBtns) {
    btn.classList.toggle('active', Number(btn.dataset.bpm) === bpm);
  }
}

function syncControlsUI() {
  syncBpmUI();
  if (dom.timeSig) dom.timeSig.value = String(metroState.beatsPerBar);
  if (dom.subdiv) dom.subdiv.value = String(metroState.subdiv);
  if (dom.accentToggle) dom.accentToggle.checked = metroState.accentFirst;
  if (dom.volumeSlider) dom.volumeSlider.value = String(Math.round(metroState.volume * 100));
  updateAccentLabelUI();
  renderBeatDots();
  updateToggleUI();
}

function updateToggleUI() {
  const btn = dom.toggleBtn;
  if (!btn) return;
  if (metroState.running) {
    btn.textContent = '⏸ Stop';
    btn.classList.add('active');
  } else {
    btn.textContent = '▶ Start';
    btn.classList.remove('active');
  }
}

function releaseMasterGain() {
  if (!metroState.masterGain) return;
  try {
    if (metroState.audioCtx) {
      metroState.masterGain.gain.setValueAtTime(0, metroState.audioCtx.currentTime);
    }
    metroState.masterGain.disconnect();
  } catch {}
  metroState.masterGain = null;
}

function scheduleClickSound(time, stepIndex) {
  const ctx = metroState.audioCtx;
  const dest = metroState.masterGain;
  if (!ctx || !dest) return;

  const isMainBeat = stepIndex % metroState.subdiv === 0;
  const beatIdx = Math.floor(stepIndex / metroState.subdiv);
  const isAccent = isMainBeat && beatIdx === 0 && metroState.accentFirst;
  const isSecondaryAccent = isMainBeat && metroState.beatsPerBar === 6 && beatIdx === 3 && metroState.accentFirst;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  let freq = 640;
  let peak = metroState.volume * 0.42;
  let duration = 0.032;

  if (isAccent) {
    freq = 1320;
    peak = metroState.volume * 0.9;
    duration = 0.05;
  } else if (isSecondaryAccent) {
    freq = 1080;
    peak = metroState.volume * 0.78;
    duration = 0.044;
  } else if (isMainBeat) {
    freq = 880;
    peak = metroState.volume * 0.68;
    duration = 0.04;
  }

  osc.type = (isAccent || isSecondaryAccent) ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime(freq, time);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.55, time + duration);

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(Math.max(0.01, peak), time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  osc.connect(gain).connect(dest);
  osc.start(time);
  osc.stop(time + duration + 0.008);

  if (isMainBeat) {
    const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
    const tId = setTimeout(() => {
      metroState.visualTimers.delete(tId);
      if (metroState.running) {
        flashBeatDot(beatIdx);
        metroState.onBeat({ beatIdx, isAccent, isSecondaryAccent });
      }
    }, delayMs);
    metroState.visualTimers.add(tId);
  }
}

function schedulerTick() {
  if (!metroState.running || !metroState.audioCtx) return;

  const now = metroState.audioCtx.currentTime;
  const lookaheadSec = 0.1;
  const totalSteps = metroState.beatsPerBar * metroState.subdiv;

  if (metroState.nextNoteTime < now - 0.12) {
    metroState.nextNoteTime = now + 0.04;
    metroState.currentStep = 0;
  }

  let scheduled = 0;
  while (metroState.nextNoteTime < now + lookaheadSec && scheduled < 8) {
    scheduleClickSound(metroState.nextNoteTime, metroState.currentStep);
    const secondsPerBeat = 60.0 / metroState.bpm;
    metroState.nextNoteTime += secondsPerBeat / metroState.subdiv;
    metroState.currentStep = (metroState.currentStep + 1) % totalSteps;
    scheduled++;
  }
}

export function getMetronomeBpm() {
  return metroState.bpm;
}

export function setMetronomeBpm(bpm) {
  metroState.bpm = clampBpm(bpm);
  syncBpmUI();
  saveMetroPrefs();
  notifyStateChange();
}

export function setMetronomeTimeSig(timeSig) {
  metroState.beatsPerBar = parseBeatsPerBar(timeSig);
  metroState.currentStep = 0;
  if (dom.timeSig) dom.timeSig.value = String(metroState.beatsPerBar);
  updateAccentLabelUI();
  renderBeatDots();
  saveMetroPrefs();
  notifyStateChange();
}

export function startMetronome() {
  if (metroState.running) return true;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return false;

  if (!metroState.audioCtx) {
    metroState.audioCtx = new AudioCtx();
  }
  if (metroState.audioCtx.state === 'suspended') {
    metroState.audioCtx.resume().catch(() => {});
  }

  releaseMasterGain();
  const masterGain = metroState.audioCtx.createGain();
  masterGain.gain.setValueAtTime(1, metroState.audioCtx.currentTime);
  masterGain.connect(metroState.audioCtx.destination);
  metroState.masterGain = masterGain;

  metroState.running = true;
  metroState.currentStep = 0;
  metroState.nextNoteTime = metroState.audioCtx.currentTime + 0.04;

  updateToggleUI();
  metroState.onWakeLockChange(true);
  notifyStateChange();
  schedulerTick();
  metroState.timerId = setInterval(schedulerTick, 25);
  return true;
}

export function stopMetronome() {
  if (!metroState.running) return;
  metroState.running = false;

  if (metroState.timerId) {
    clearInterval(metroState.timerId);
    metroState.timerId = null;
  }
  clearVisualDots();
  releaseMasterGain();

  if (metroState.audioCtx && metroState.audioCtx.state === 'running') {
    metroState.audioCtx.suspend().catch(() => {});
  }

  updateToggleUI();
  metroState.onWakeLockChange(false);
  notifyStateChange();
}

export function toggleMetronome() {
  if (metroState.running) stopMetronome();
  else startMetronome();
}

export function isMetronomeRunning() {
  return metroState.running;
}

function handleTapTempo() {
  const now = performance.now();
  const last = metroState.tapTimes[metroState.tapTimes.length - 1];
  if (last && now - last > 2200) {
    metroState.tapTimes = [];
  }
  metroState.tapTimes.push(now);
  if (metroState.tapTimes.length > 6) {
    metroState.tapTimes.shift();
  }

  if (metroState.tapTimes.length >= 2) {
    let sum = 0;
    for (let i = 1; i < metroState.tapTimes.length; i++) {
      sum += metroState.tapTimes[i] - metroState.tapTimes[i - 1];
    }
    const avgMs = sum / (metroState.tapTimes.length - 1);
    if (avgMs > 0) {
      setMetronomeBpm(60000 / avgMs);
    }
  }
}

export function initMetronome({ onWakeLockChange, onStateChange, onBeat } = {}) {
  if (onWakeLockChange) metroState.onWakeLockChange = onWakeLockChange;
  if (onStateChange) metroState.onStateChange = onStateChange;
  if (onBeat) metroState.onBeat = onBeat;
  if (metroState.initialized) return;
  metroState.initialized = true;

  cacheDomRefs();
  loadMetroPrefs();
  syncControlsUI();
  notifyStateChange();

  dom.bpmSlider?.addEventListener('input', e => setMetronomeBpm(e.target.value));
  $('btnMetroMinus5')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setMetronomeBpm(metroState.bpm - 5);
  });
  $('btnMetroMinus1')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setMetronomeBpm(metroState.bpm - 1);
  });
  $('btnMetroPlus1')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setMetronomeBpm(metroState.bpm + 1);
  });
  $('btnMetroPlus5')?.addEventListener('click', e => {
    e.currentTarget.blur();
    setMetronomeBpm(metroState.bpm + 5);
  });

  dom.presets?.addEventListener('click', e => {
    const btn = e.target.closest('[data-bpm]');
    if (!btn) return;
    btn.blur();
    setMetronomeBpm(btn.dataset.bpm);
  });

  dom.timeSig?.addEventListener('change', e => {
    e.currentTarget.blur();
    setMetronomeTimeSig(e.target.value);
  });

  dom.subdiv?.addEventListener('change', e => {
    e.currentTarget.blur();
    const next = Number(e.target.value);
    metroState.subdiv = [1, 2, 3, 4].includes(next) ? next : 1;
    metroState.currentStep = 0;
    saveMetroPrefs();
  });

  dom.accentToggle?.addEventListener('change', e => {
    e.currentTarget.blur();
    metroState.accentFirst = e.target.checked;
    renderBeatDots();
    saveMetroPrefs();
  });

  dom.volumeSlider?.addEventListener('input', e => {
    metroState.volume = Math.max(0.1, Math.min(1, (Number(e.target.value) || 80) / 100));
    saveMetroPrefs();
  });

  dom.toggleBtn?.addEventListener('click', e => {
    e.currentTarget.blur();
    toggleMetronome();
  });
  dom.tapBtn?.addEventListener('click', e => {
    e.currentTarget.blur();
    handleTapTempo();
  });
}