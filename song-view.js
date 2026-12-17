import {
  transposeKey,
  shouldUseFlats,
  renderSongHtml,
  renderStrummingStripHtml
} from './parser.js';

import {
  getChordPositions,
  renderChordSvg,
  renderUnknownChordSvg
} from './chords.js';

import {
  TUNING_PRESETS,
  stopTuner,
  setTunerPreset,
  matchTuningPresetKey
} from './tuner.js';

import {
  setMetronomeBpm,
  setMetronomeTimeSig,
  startMetronome,
  stopMetronome,
  isMetronomeRunning
} from './metronome.js';

import { stopPractice } from './practice.js';

import {
  startAudioScroll,
  stopAudioScroll,
  refreshAudioScrollTargets,
  notifyAudioManualScroll,
  syncAudioScrollToElement,
  isAudioScrollRunning,
  getAudioScrollMode
} from './audio-scroll.js';

import {
  EASY_OPEN_KEYS,
  state,
  $,
  showToast,
  blurEl,
  escapeHtml,
  isSignedIn,
  isAdmin,
  hasAnyStrumming,
  getEffectiveSongPrefs,
  hasSavedPersonalOverride,
  getActiveSong,
  applyFontSize,
  syncSpeedControlsUI
} from './state.js';

import {
  savePrefs,
  persistSong,
  persistLibraryDefaultSpeed,
  saveUserSongPrefs
} from './cloud.js';

let lastBodyTapTime = 0;
let lastBodyTapX = 0;
let lastBodyTapY = 0;
let lyricSyncTimer = null;

const hooks = {
  setView: () => {},
  navigateToMainTab: () => {},
  pushViewHistory: () => {},
  updateHeaderActions: () => {},
  openModal: () => {},
  closeModal: () => {},
  promptSignIn: () => {},
  setWakeLockHolder: () => {},
  applyPendingReloadIfIdle: () => false
};

export function initSongView(callbacks = {}) {
  Object.assign(hooks, callbacks);
}

// ============================================================
// SONG PERFORMANCE VIEW
// ============================================================
export function syncSongBpmChipUI() {
  const bpmBtn = $('songMetaRow')?.querySelector('[data-open-bpm]');
  if (!bpmBtn) return;
  const active = Boolean(isMetronomeRunning() && state.songBpmMetroActive);
  bpmBtn.classList.toggle('bpm-active', active);
  bpmBtn.setAttribute('aria-pressed', String(active));
}

export function syncSongFavButtonUI(song) {
  const favBtn = $('btnToggleFav');
  if (!favBtn || !song) return;
  const eff = state.sharedSong ? { favorite: false } : getEffectiveSongPrefs(song);
  favBtn.classList.toggle('hidden', Boolean(state.sharedSong));
  favBtn.classList.toggle('is-fav', eff.favorite);
  favBtn.textContent = eff.favorite ? '★' : '☆';
}

function getTuningPitchOffset(tuningStr = '') {
  const key = matchTuningPresetKey(tuningStr);
  if (key === 'eb') return -1;
  if (key === 'dStandard') return -2;
  return 0;
}

function getCapoShapeShift(song) {
  if (!song || !state.prefs.capoTranspose) return state.viewTranspose;
  const baseCapo = Number(song.capo) || 0;
  return state.viewTranspose - (state.viewCapo - baseCapo);
}

function updateCapoDropdownLabels(song) {
  const select = $('capoSelect');
  if (!select || !song) return;

  const baseCapo = Number(song.capo) || 0;
  const showShapeKeys = Boolean(state.prefs.capoTranspose && song.key);

  for (const opt of select.options) {
    const fret = Number(opt.value) || 0;
    if (!showShapeKeys) {
      opt.textContent = fret === 0 ? 'None' : String(fret);
      continue;
    }

    const shapeKey = transposeKey(song.key, state.viewTranspose - (fret - baseCapo));
    const easyStar = EASY_OPEN_KEYS.has(shapeKey) ? ' ★' : '';
    if (fret === 0) {
      opt.textContent = baseCapo > 0 ? `0 (${shapeKey})${easyStar}` : 'None';
    } else {
      opt.textContent = `${fret} (${shapeKey})${easyStar}`;
    }
  }
}

export function renderStrummingStrip(song) {
  const btn = $('btnToggleStrumBar');
  const strip = $('strummingStrip');
  const available = hasAnyStrumming(song);

  if (!available) {
    state.showStrumBar = false;
    btn?.classList.add('hidden');
    btn?.classList.remove('active');
    if (strip) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
    }
    return;
  }

  btn?.classList.remove('hidden');
  btn?.classList.toggle('active', state.showStrumBar);

  if (!strip) return;
  if (!state.showStrumBar) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }

  strip.innerHTML = renderStrummingStripHtml(song.strumming, song.strummingHalf, song.strumGrid, song.timeSig || '4/4');
  strip.classList.remove('hidden');
}

export function openSong(song, isShared = false, options = {}) {
  const { pushHistory = true } = options;

  if (state.songBpmMetroActive) {
    stopMetronome();
    state.songBpmMetroActive = false;
  }

  state.sharedSong = isShared ? song : null;
  state.currentSongId = isShared ? null : song.id;
  state.currentSongSource = isShared ? null : song.source;

  const eff = isShared
    ? { transposeOffset: song.transposeOffset || 0, capo: song.capo || 0, scrollSpeed: song.scrollSpeed || 35 }
    : getEffectiveSongPrefs(song);

  state.viewTranspose = eff.transposeOffset;
  state.viewCapo = eff.capo;
  state.viewScrollSpeed = eff.scrollSpeed;
  state.showChordsBar = Boolean(state.prefs.showChordsBar);
  state.showStrumBar = Boolean(state.prefs.showStrumBar && hasAnyStrumming(song));

  if (pushHistory) {
    hooks.pushViewHistory('song', { songId: song.id, source: song.source });
  }
  hooks.setView('song');
  renderSongView(song, true);
}

function getAudioPitchOffset() {
  const song = getActiveSong();
  const capoShift = Math.max(0, Number(state.viewCapo) || 0);
  const tuningShift = song ? getTuningPitchOffset(song.tuning) : 0;
  return capoShift + tuningShift;
}

export function renderSongView(song, syncControls = true) {
  $('headerTitle').textContent = song.title;
  $('songTitleDisplay').textContent = song.title;
  $('songArtistDisplay').textContent = song.artist || '';
  $('songArtistDisplay').classList.toggle('hidden', !song.artist);

  syncSongFavButtonUI(song);

  // Universal Capo-Shape logic: when Capo shifts with Auto-transpose ON, Key chip shows true sounding key
  const baseCapo = Number(song.capo) || 0;
  const capoDelta = state.prefs.capoTranspose ? (state.viewCapo - baseCapo) : 0;
  const shapeShift = getCapoShapeShift(song);
  const effKey = transposeKey(song.key, state.viewTranspose);
  const soundingKey = transposeKey(song.key, state.viewTranspose + baseCapo);
  const shapeKey = transposeKey(song.key, shapeShift);

  const bpmActive = Boolean(isMetronomeRunning() && state.songBpmMetroActive);
  const meta = [];
  if (effKey) {
    const keyLabel = capoDelta !== 0 ? soundingKey : effKey;
    meta.push(`<span class="meta-chip accent">Key ${escapeHtml(keyLabel)}</span>`);
  }
  if (state.viewCapo > 0) {
    const showShapeHint = Boolean(state.prefs.capoTranspose && capoDelta !== 0 && shapeKey);
    const capoLabel = showShapeHint
      ? `Capo ${state.viewCapo} (${escapeHtml(shapeKey)} shapes)`
      : `Capo ${state.viewCapo}`;
    meta.push(`<span class="meta-chip accent">${capoLabel}</span>`);
  }
  if (song.bpm) {
    const sigText = song.timeSig && song.timeSig !== '4/4' ? ` (${song.timeSig})` : '';
    meta.push(`<button type="button" class="meta-chip clickable${bpmActive ? ' bpm-active' : ''}" data-open-bpm="${song.bpm}" aria-pressed="${bpmActive}" title="Tap to start or stop metronome at ${song.bpm} BPM${sigText}">♩ ${song.bpm} BPM</button>`);
  }
  if (song.timeSig && song.timeSig !== '4/4') {
    meta.push(`<span class="meta-chip">${escapeHtml(song.timeSig)}</span>`);
  }
  if (song.tuning && song.tuning !== 'Standard') {
    const tuningPresetKey = matchTuningPresetKey(song.tuning);
    if (tuningPresetKey) {
      meta.push(`<button type="button" class="meta-chip clickable" data-open-tuning="${escapeHtml(tuningPresetKey)}" title="Open Tuner in ${escapeHtml(song.tuning)}">🎸 ${escapeHtml(song.tuning)}</button>`);
    } else {
      meta.push(`<span class="meta-chip">${escapeHtml(song.tuning)}</span>`);
    }
  }
  for (const t of song.tags) meta.push(`<span class="meta-chip">${escapeHtml(t)}</span>`);
  $('songMetaRow').innerHTML = meta.join('');

  const notesEl = $('songNotesDisplay');
  notesEl.textContent = song.notes || '';
  notesEl.classList.toggle('hidden', !song.notes);

  updateCapoDropdownLabels(song);

  if (syncControls) {
    $('capoSelect').value = String(state.viewCapo);
    syncSpeedControlsUI();
    applyFontSize();
  }

  $('transposeReadout').textContent = state.viewTranspose > 0 ? `+${state.viewTranspose}` : String(state.viewTranspose);
  $('btnToggleChordsBar').classList.toggle('active', state.showChordsBar);

  renderStrummingStrip(song);

  const preferFlat = shouldUseFlats(song.key, shapeShift);
  const { html, chords } = renderSongHtml(song.content, shapeShift, preferFlat);
  state.currentRenderedChords = chords;
  $('songBody').innerHTML = html || '<div class="comment-line">No lyrics or chords yet.</div>';

  renderChordsUsedStrip(chords);
  updateSaveViewPrefsButton(song);
  hooks.updateHeaderActions();

  if (isAudioScrollRunning()) {
    refreshAudioScrollTargets($('songBody'), getAudioPitchOffset());
  }
}

export function updateSaveViewPrefsButton(song) {
  const saveBtn = $('btnSaveViewPrefs');
  const resetBtn = $('btnResetViewPrefs');

  if (state.sharedSong) {
    saveBtn.classList.add('hidden');
    resetBtn.classList.add('hidden');
    return;
  }

  const eff = getEffectiveSongPrefs(song);
  const dirty =
    state.viewTranspose !== eff.transposeOffset ||
    state.viewCapo !== eff.capo ||
    state.viewScrollSpeed !== eff.scrollSpeed;

  saveBtn.textContent = 'Save';
  saveBtn.title = isAdmin() && song.source === 'library'
    ? 'Save scroll speed as Library default and key/capo to your personal prefs'
    : 'Save your personal preferences for this song';

  saveBtn.classList.toggle('hidden', !dirty);

  const differsFromSongBase =
    state.viewTranspose !== (song.transposeOffset || 0) ||
    state.viewCapo !== (song.capo || 0) ||
    state.viewScrollSpeed !== (song.scrollSpeed || 35);
  const canReset = differsFromSongBase || hasSavedPersonalOverride(song.id);
  resetBtn.classList.toggle('hidden', !canReset);
}

export function renderChordsUsedStrip(chords) {
  const strip = $('chordsUsedStrip');
  $('btnToggleChordsBar')?.classList.toggle('active', state.showChordsBar);
  if (!state.showChordsBar || !chords.length) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }

  const leftHanded = Boolean(state.prefs.leftHanded);
  strip.classList.remove('hidden');
  strip.innerHTML = chords.map(name => {
    const { positions } = getChordPositions(name);
    const svg = positions.length
      ? renderChordSvg(positions[0], { compact: true, leftHanded })
      : renderUnknownChordSvg(name, { compact: true });
    return `
      <div class="chord-strip-card" role="button" tabindex="0" data-chord="${escapeHtml(name)}">
        <div class="chord-strip-name">${escapeHtml(name)}</div>
        ${svg}
      </div>
    `;
  }).join('');
}

// ============================================================
// CHORD DIAGRAM MODAL
// ============================================================
export function openChordModal(chordName) {
  const info = getChordPositions(chordName);
  state.modalChordName = chordName;
  state.modalPositions = info.positions;
  state.modalVoicingIndex = 0;

  $('chordModalTitle').textContent = info.simplified ? `${chordName} (basic)` : chordName;
  renderChordModalVoicing();
  hooks.openModal('modalChord');
}

export function renderChordModalVoicing() {
  const list = state.modalPositions;
  const box = $('chordSvgContainer');
  const counter = $('voicingCounter');

  if (!list.length) {
    box.innerHTML = renderUnknownChordSvg(state.modalChordName, { compact: false });
    counter.textContent = '0 / 0';
    $('btnVoicingPrev').disabled = true;
    $('btnVoicingNext').disabled = true;
    return;
  }

  const idx = ((state.modalVoicingIndex % list.length) + list.length) % list.length;
  state.modalVoicingIndex = idx;
  box.innerHTML = renderChordSvg(list[idx], {
    compact: false,
    leftHanded: Boolean(state.prefs.leftHanded)
  });
  counter.textContent = `${idx + 1} / ${list.length}`;
  $('btnVoicingPrev').disabled = list.length <= 1;
  $('btnVoicingNext').disabled = list.length <= 1;
}

// ============================================================
// HYBRID AUTO-SCROLL & MIC SCROLL
// ============================================================
function setAudioStatusPill({ text = '', state: pillState = 'hidden' } = {}) {
  const el = $('audioScrollStatus');
  if (!el) return;
  if (pillState === 'hidden' || !text) {
    el.classList.add('hidden');
    el.classList.remove('listening', 'active-match');
    el.textContent = '';
    return;
  }
  el.textContent = text;
  el.classList.remove('hidden', 'listening', 'active-match');
  el.classList.add(pillState === 'active-match' ? 'active-match' : 'listening');
}

function getScrollPxPerSec(speedVal) {
  const num = Number(speedVal);
  const clamped = Math.max(1, Math.min(100, Number.isFinite(num) ? num : 35));
  const norm = (clamped - 1) / 99;
  return 4 + Math.pow(norm, 1.35) * 50;
}

function isPageAtBottom() {
  return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
}

function updateScrollButton(counting = false) {
  const btn = $('btnScrollToggle');
  const micActive = isAudioScrollRunning();
  if (state.scrolling || micActive) {
    btn.textContent = state.scrollMode === 'auto' ? '⏸ Pause' : '⏹ Stop';
    btn.classList.add('active');
  } else if (counting) {
    btn.textContent = '✕ Cancel';
    btn.classList.add('active');
  } else {
    btn.textContent = state.scrollMode === 'auto' ? '▶ Scroll' : '🎤 Listen';
    btn.classList.remove('active');
  }
}

function startScrollLoop() {
  state.scrolling = true;
  state.scrollLastTs = performance.now();
  state.scrollCarry = 0;
  state.scrollYieldUntil = 0;
  updateScrollButton();
  hooks.setWakeLockHolder('scroll', true);

  const step = ts => {
    if (!state.scrolling) return;
    const dt = Math.min((ts - state.scrollLastTs) / 1000, 0.1);
    state.scrollLastTs = ts;

    const shouldAdvance =
      ts >= state.scrollYieldUntil &&
      (state.scrollMode === 'auto' || (state.scrollMode === 'sound' && state.audioSoundActive));

    if (shouldAdvance) {
      const pxPerSec = getScrollPxPerSec(state.viewScrollSpeed);
      state.scrollCarry += pxPerSec * dt;

      if (state.scrollCarry >= 1) {
        const move = Math.floor(state.scrollCarry);
        state.scrollCarry -= move;
        window.scrollBy(0, move);
      }

      if (isPageAtBottom()) {
        stopAutoScroll({ stopMetro: state.songBpmMetroActive });
        showToast('Reached end of song');
        return;
      }
    }

    state.scrollRaf = requestAnimationFrame(step);
  };

  state.scrollRaf = requestAnimationFrame(step);
}

export async function toggleAutoScroll() {
  if (state.scrolling || state.countdownTimer || isAudioScrollRunning()) {
    stopAutoScroll({ stopMetro: state.songBpmMetroActive });
    return;
  }

  if (state.scrollMode === 'auto' || state.scrollMode === 'sound') {
    if (document.documentElement.scrollHeight - window.innerHeight <= 4) {
      showToast('Song already fits on screen');
      return;
    }
    if (isPageAtBottom()) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  if (state.scrollMode === 'sound' || state.scrollMode === 'chord') {
    stopTuner();
    stopMetronome();
    stopPractice();
    state.audioSoundActive = false;

    const started = await startAudioScroll({
      mode: state.scrollMode,
      container: $('songBody'),
      pitchOffset: getAudioPitchOffset(),
      onSoundActivity: active => {
        state.audioSoundActive = Boolean(active);
      },
      onModeChange: nextMode => {
        state.scrollMode = nextMode;
        if ($('scrollModeSelect')) $('scrollModeSelect').value = nextMode;
      },
      onStatus: setAudioStatusPill,
      onToast: showToast,
      onWakeLockChange: active => hooks.setWakeLockHolder('audioScroll', active)
    });

    if (!started) {
      updateScrollButton(false);
      return;
    }

    const activeMode = getAudioScrollMode() || state.scrollMode;
    if (activeMode === 'sound') {
      if (document.documentElement.scrollHeight - window.innerHeight <= 4) {
        stopAutoScroll();
        showToast('Song already fits on screen');
        return;
      }
      if (isPageAtBottom()) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      startScrollLoop();
    } else {
      updateScrollButton(false);
    }
    return;
  }

  if (!state.prefs.countdown) {
    startScrollLoop();
    return;
  }

  let count = 3;
  const badge = $('scrollCountdown');
  badge.textContent = String(count);
  badge.classList.remove('hidden');
  updateScrollButton(true);

  state.countdownTimer = setInterval(() => {
    count--;
    if (count <= 0) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
      badge.classList.add('hidden');
      startScrollLoop();
    } else {
      badge.textContent = String(count);
    }
  }, 1000);
}

export function stopAutoScroll({ stopMetro = false, allowReload = true } = {}) {
  if (lyricSyncTimer) {
    clearTimeout(lyricSyncTimer);
    lyricSyncTimer = null;
  }
  if (state.countdownTimer) {
    clearInterval(state.countdownTimer);
    state.countdownTimer = null;
  }
  if (state.scrollRaf) {
    cancelAnimationFrame(state.scrollRaf);
    state.scrollRaf = null;
  }
  state.scrolling = false;
  state.audioSoundActive = false;
  stopAudioScroll();
  setAudioStatusPill({ text: '', state: 'hidden' });
  $('scrollCountdown').classList.add('hidden');
  updateScrollButton(false);
  hooks.setWakeLockHolder('scroll', false);
  hooks.setWakeLockHolder('audioScroll', false);

  if (stopMetro && isMetronomeRunning()) {
    stopMetronome();
  }

  if (allowReload) {
    hooks.applyPendingReloadIfIdle();
  }
}

// ============================================================
// SHARE MODAL (SIGNED-IN USERS ONLY)
// ============================================================
function updateShareLinkUI(song) {
  const box = $('shareLinkBox');
  if (!song.isPublic || !state.user) {
    box.classList.add('hidden');
    return;
  }
  const base = `${window.location.origin}${window.location.pathname}`;
  const url = `${base}?u=${encodeURIComponent(state.user.uid)}&s=${encodeURIComponent(song.id)}`;
  $('shareUrlInput').value = url;
  box.classList.remove('hidden');
  $('btnNativeShare').classList.toggle('hidden', !navigator.share);
}

export function openShareModal() {
  if (!isSignedIn()) return;
  const song = getActiveSong();
  if (!song || state.sharedSong) return;

  if (song.source === 'library') {
    $('shareToggleRow').classList.add('hidden');
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = `${base}?lib=${encodeURIComponent(song.id)}`;
    $('shareUrlInput').value = url;
    $('shareLinkBox').classList.remove('hidden');
    $('btnNativeShare').classList.toggle('hidden', !navigator.share);
    $('shareStatusHint').textContent = 'Anyone with this link can open this Library song directly without signing in.';
    hooks.openModal('modalShare');
    return;
  }

  $('shareToggleRow').classList.remove('hidden');
  if (!state.fbReady || !state.user) {
    $('shareToggle').checked = false;
    $('shareToggle').disabled = true;
    $('shareLinkBox').classList.add('hidden');
    $('shareStatusHint').textContent = 'Connect online and sign in to Cloud Sync in Settings to generate a public read-only link for friends.';
    hooks.openModal('modalShare');
    return;
  }

  $('shareToggle').disabled = false;
  $('shareToggle').checked = Boolean(song.isPublic);
  $('shareStatusHint').textContent = 'Anyone with the link can view, transpose, and auto-scroll this personal song without logging in.';
  updateShareLinkUI(song);
  hooks.openModal('modalShare');
}

// ============================================================
// SONG VIEW, CHORD MODAL, SCROLL & SHARE EVENTS
// ============================================================
export function bindSongViewEvents() {
  // Song Meta Chips -> Toggle Metronome (BPM + Time Sig) & Tuner Preset Shortcut (Tuning)
  $('songMetaRow').addEventListener('click', e => {
    const bpmBtn = e.target.closest('[data-open-bpm]');
    if (bpmBtn) {
      blurEl(bpmBtn);
      const bpm = Number(bpmBtn.dataset.openBpm);
      if (!Number.isFinite(bpm)) return;

      if (isMetronomeRunning() && state.songBpmMetroActive) {
        stopMetronome();
        state.songBpmMetroActive = false;
        syncSongBpmChipUI();
      } else {
        if (isAudioScrollRunning()) stopAutoScroll({ allowReload: false });
        stopPractice();
        const activeSong = getActiveSong();
        setMetronomeTimeSig(activeSong?.timeSig || '4/4');
        setMetronomeBpm(bpm);
        state.songBpmMetroActive = true;
        startMetronome();
        syncSongBpmChipUI();
      }
      return;
    }

    const tuningBtn = e.target.closest('[data-open-tuning]');
    if (tuningBtn) {
      blurEl(tuningBtn);
      const presetKey = tuningBtn.dataset.openTuning;
      if (!presetKey || !TUNING_PRESETS[presetKey]) return;
      stopAutoScroll({ stopMetro: state.songBpmMetroActive, allowReload: false });
      setTunerPreset(presetKey, { silent: true });
      state.historyDepth = 0;
      hooks.navigateToMainTab('tuner');
      showToast(`Tuner set to ${TUNING_PRESETS[presetKey].label}`);
    }
  });

  // Song performance controls
  $('btnToggleFav').addEventListener('click', async e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song || state.sharedSong) return;
    if (!isSignedIn()) {
      hooks.promptSignIn('Sign in to save Favorites');
      return;
    }
    const eff = getEffectiveSongPrefs(song);
    await saveUserSongPrefs(song.id, { favorite: !eff.favorite });
    syncSongFavButtonUI(song);
  });

  $('btnTransDown').addEventListener('click', e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song) return;
    state.viewTranspose = state.viewTranspose <= -11 ? 0 : state.viewTranspose - 1;
    renderSongView(song, false);
  });

  $('btnTransUp').addEventListener('click', e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song) return;
    state.viewTranspose = state.viewTranspose >= 11 ? 0 : state.viewTranspose + 1;
    renderSongView(song, false);
  });

  $('transposeReadout').addEventListener('click', e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song || state.viewTranspose === 0) return;
    state.viewTranspose = 0;
    renderSongView(song, false);
    showToast('Transpose reset to 0');
  });

  $('capoSelect').addEventListener('change', e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song) return;
    state.viewCapo = Number(e.target.value) || 0;
    renderSongView(song, false);
  });

  // Text Size Stepper (− / + / tap number to reset to 17)
  $('btnFontDown').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.prefs.fontSize = Math.max(12, (Number(state.prefs.fontSize) || 17) - 1);
    applyFontSize();
    savePrefs();
  });

  $('btnFontUp').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.prefs.fontSize = Math.min(28, (Number(state.prefs.fontSize) || 17) + 1);
    applyFontSize();
    savePrefs();
  });

  $('fontSizeVal').addEventListener('click', e => {
    blurEl(e.currentTarget);
    if (state.prefs.fontSize === 17) return;
    state.prefs.fontSize = 17;
    applyFontSize();
    savePrefs();
    showToast('Text size reset to 17');
  });

  // Full-Width Scroll Speed Slider + Fine-Tune Buttons (1..100)
  const setScrollSpeed = nextVal => {
    const num = Number(nextVal);
    const safe = Number.isFinite(num) ? Math.round(num) : 35;
    state.viewScrollSpeed = Math.max(1, Math.min(100, safe));
    syncSpeedControlsUI();
    const song = getActiveSong();
    if (song) updateSaveViewPrefsButton(song);
  };

  $('scrollSpeedSlider').addEventListener('input', e => {
    setScrollSpeed(e.target.value);
  });

  $('scrollSpeedSlider').addEventListener('change', e => {
    blurEl(e.currentTarget);
  });

  $('btnSpeedDown').addEventListener('click', e => {
    blurEl(e.currentTarget);
    setScrollSpeed(state.viewScrollSpeed - 1);
  });

  $('btnSpeedUp').addEventListener('click', e => {
    blurEl(e.currentTarget);
    setScrollSpeed(state.viewScrollSpeed + 1);
  });

  $('scrollSpeedVal').addEventListener('click', e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song) return;
    const defaultSpeed = song.scrollSpeed || 35;
    if (state.viewScrollSpeed === defaultSpeed) return;
    setScrollSpeed(defaultSpeed);
    showToast(`Speed reset to ${defaultSpeed}`);
  });

  $('btnToggleChordsBar').addEventListener('click', e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song) return;
    state.showChordsBar = !state.showChordsBar;
    renderChordsUsedStrip(state.currentRenderedChords);
  });

  $('btnToggleStrumBar').addEventListener('click', e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song || !hasAnyStrumming(song)) return;
    state.showStrumBar = !state.showStrumBar;
    renderStrummingStrip(song);
  });

  // Save Prefs (Admin on Library song -> Scroll Speed becomes Library Default; Transpose/Capo remain personal)
  $('btnSaveViewPrefs').addEventListener('click', async e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song || state.sharedSong) return;
    if (!isSignedIn()) {
      hooks.promptSignIn('Sign in to save your transpose, capo & speed preferences');
      return;
    }

    if (isAdmin() && song.source === 'library') {
      const baseSpeed = song.scrollSpeed || 35;
      const eff = getEffectiveSongPrefs(song);
      const speedChanged = state.viewScrollSpeed !== baseSpeed;
      const keyOrCapoChanged = state.viewTranspose !== eff.transposeOffset || state.viewCapo !== eff.capo;

      try {
        if (speedChanged) {
          await persistLibraryDefaultSpeed(song, state.viewScrollSpeed);
        }

        const personalPatch = {};
        const removeKeys = [];

        if (speedChanged) {
          removeKeys.push('scrollSpeed');
        }
        if (keyOrCapoChanged) {
          personalPatch.transposeOffset = state.viewTranspose;
          personalPatch.capo = state.viewCapo;
        }

        if (Object.keys(personalPatch).length > 0 || removeKeys.length > 0) {
          await saveUserSongPrefs(song.id, personalPatch, removeKeys);
        }

        const refreshed = getActiveSong() || song;
        updateSaveViewPrefsButton(refreshed);

        if (speedChanged && keyOrCapoChanged) {
          showToast('Saved Library default speed & your key/capo');
        } else if (speedChanged) {
          showToast('Saved default scroll speed for Library');
        } else {
          showToast('Saved your personal key & capo');
        }
      } catch (err) {
        console.error('Save library default speed error:', err);
        showToast(`Could not update Library default: ${err?.message || 'Permission denied'}`);
      }
      return;
    }

    const saved = await saveUserSongPrefs(song.id, {
      transposeOffset: state.viewTranspose,
      capo: state.viewCapo,
      scrollSpeed: state.viewScrollSpeed
    });
    if (saved) {
      updateSaveViewPrefsButton(song);
      showToast('Saved to your personal preferences');
    }
  });

  // Reset to Default Song Settings (keeps Favorite intact)
  $('btnResetViewPrefs').addEventListener('click', async e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song || state.sharedSong) return;

    state.viewTranspose = song.transposeOffset || 0;
    state.viewCapo = song.capo || 0;
    state.viewScrollSpeed = song.scrollSpeed || 35;

    if (isSignedIn() && hasSavedPersonalOverride(song.id)) {
      await saveUserSongPrefs(song.id, {}, ['transposeOffset', 'capo', 'scrollSpeed']);
    }

    renderSongView(song, true);
    showToast('Reset to song defaults');
  });

  // Chord tap (opens diagram normally, or jumps sync directly when Mic Chord is active) + Double-tap lyrics toggle
  $('songBody').addEventListener('click', e => {
    const micChordActive = isAudioScrollRunning() && getAudioScrollMode() === 'chord';
    const chordTarget = e.target.closest('[data-chord]');

    if (chordTarget) {
      blurEl(chordTarget);
      lastBodyTapTime = 0;
      if (lyricSyncTimer) {
        clearTimeout(lyricSyncTimer);
        lyricSyncTimer = null;
      }
      if (micChordActive) {
        syncAudioScrollToElement(chordTarget);
      } else {
        openChordModal(chordTarget.dataset.chord);
      }
      return;
    }

    const now = Date.now();
    const dx = Math.abs(e.clientX - lastBodyTapX);
    const dy = Math.abs(e.clientY - lastBodyTapY);

    if (now - lastBodyTapTime < 340 && dx < 36 && dy < 36) {
      lastBodyTapTime = 0;
      if (lyricSyncTimer) {
        clearTimeout(lyricSyncTimer);
        lyricSyncTimer = null;
      }
      toggleAutoScroll();
      return;
    }

    lastBodyTapTime = now;
    lastBodyTapX = e.clientX;
    lastBodyTapY = e.clientY;

    if (micChordActive) {
      const clickedEl = e.target;
      if (lyricSyncTimer) clearTimeout(lyricSyncTimer);
      lyricSyncTimer = setTimeout(() => {
        lyricSyncTimer = null;
        if (isAudioScrollRunning() && getAudioScrollMode() === 'chord') {
          syncAudioScrollToElement(clickedEl);
        }
      }, 240);
    }
  });

  $('songBody').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const chordTarget = e.target.closest('[data-chord]');
    if (!chordTarget) return;
    e.preventDefault();
    if (isAudioScrollRunning() && getAudioScrollMode() === 'chord') {
      syncAudioScrollToElement(chordTarget);
    } else {
      openChordModal(chordTarget.dataset.chord);
    }
  });

  $('chordsUsedStrip').addEventListener('click', e => {
    const target = e.target.closest('[data-chord]');
    if (!target) return;
    blurEl(target);
    openChordModal(target.dataset.chord);
  });

  $('chordsUsedStrip').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target.closest('[data-chord]');
    if (!target) return;
    e.preventDefault();
    openChordModal(target.dataset.chord);
  });

  // Hybrid Auto-Scroll controls & manual-scroll yield
  $('scrollModeSelect').addEventListener('change', e => {
    blurEl(e.currentTarget);
    const nextMode = e.target.value;
    if (state.scrolling || state.countdownTimer || isAudioScrollRunning()) {
      stopAutoScroll({ allowReload: false });
    }
    state.scrollMode = nextMode;
    updateScrollButton(false);

    if (nextMode === 'sound') {
      showToast('Mic Sound: scrolls while you play, pauses when silent');
    } else if (nextMode === 'chord') {
      showToast('Mic Chord: follows chords & repeats • tap any chord or line to sync');
    }
  });

  $('btnScrollToggle').addEventListener('click', e => {
    blurEl(e.currentTarget);
    toggleAutoScroll();
  });

  $('btnScrollTop').addEventListener('click', e => {
    blurEl(e.currentTarget);
    stopAutoScroll({ stopMetro: state.songBpmMetroActive });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const yieldAutoScroll = () => {
    if (state.scrolling) {
      state.scrollYieldUntil = performance.now() + 1200;
      state.scrollCarry = 0;
    }
    if (isAudioScrollRunning()) {
      notifyAudioManualScroll();
    }
  };
  window.addEventListener('wheel', yieldAutoScroll, { passive: true });
  window.addEventListener('touchmove', yieldAutoScroll, { passive: true });

  // Chord modal controls
  $('btnCloseChordModal').addEventListener('click', () => hooks.closeModal('modalChord'));
  $('btnVoicingPrev').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.modalVoicingIndex--;
    renderChordModalVoicing();
  });
  $('btnVoicingNext').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.modalVoicingIndex++;
    renderChordModalVoicing();
  });

  // Share modal controls
  $('btnCloseShareModal').addEventListener('click', () => hooks.closeModal('modalShare'));

  $('shareToggle').addEventListener('change', async e => {
    const song = getActiveSong();
    if (!song || song.source === 'library' || state.sharedSong) return;
    const saved = await persistSong({ ...song, isPublic: e.target.checked }, 'personal');
    if (!saved) return;
    updateShareLinkUI(saved);
    showToast(saved.isPublic ? 'Public link enabled' : 'Public link disabled');
  });

  $('btnCopyShare').addEventListener('click', async e => {
    blurEl(e.currentTarget);
    const url = $('shareUrlInput').value;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Share link copied');
    } catch {
      $('shareUrlInput').select();
      document.execCommand('copy');
      showToast('Share link copied');
    }
  });

  $('btnNativeShare').addEventListener('click', async e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    const url = $('shareUrlInput').value;
    if (!navigator.share || !song || !url) return;
    try {
      await navigator.share({ title: `${song.title} — Delights Chords`, url });
    } catch {}
  });
}