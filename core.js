import {
  transposeKey,
  shouldUseFlats,
  transposeChord,
  transposeSongContent,
  getChordsForKey,
  getChordsWithDegreesForKey,
  classifyDirective,
  renderSongHtml,
  renderStrummingStripHtml,
  renderInteractiveStrumEditorHtml,
  cycleStrumSlot,
  remapStrumSteps,
  parseChordToken,
  convertChordsOverLyrics,
  extractPlainLyrics,
  isTabLine,
  isBarProgressionLine
} from './parser.js';

import {
  CHORD_ROOTS,
  loadChordDatabase,
  isFullDatabaseLoaded,
  getChordPositions,
  getChordsLibraryList,
  renderChordSvg,
  renderUnknownChordSvg
} from './chords.js';

import {
  TUNING_PRESETS,
  initTuner,
  stopTuner,
  isTunerRunning,
  setTunerPreset,
  matchTuningPresetKey
} from './tuner.js';

import {
  initMetronome,
  setMetronomeBpm,
  setMetronomeTimeSig,
  startMetronome,
  stopMetronome,
  isMetronomeRunning
} from './metronome.js';

import {
  initPractice,
  stopPractice,
  isPracticeRunning,
  refreshPracticeView,
  loadSongIntoPractice
} from './practice.js';

import {
  startAudioScroll,
  stopAudioScroll,
  refreshAudioScrollTargets,
  notifyAudioManualScroll,
  syncAudioScrollToElement,
  isAudioScrollRunning,
  getAudioScrollMode
} from './audio-scroll.js';

export const APP_VERSION = 'v1.0.0';

// ============================================================
// 1. FIREBASE & GOOGLE IDENTITY CONFIG
// ============================================================
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyA6roWDHdfjdaeoEE2MZQvZ_TQLHnl-v_8",
  authDomain: "delights-chords.firebaseapp.com",
  projectId: "delights-chords",
  storageBucket: "delights-chords.firebasestorage.app",
  messagingSenderId: "842865109891",
  appId: "1:842865109891:web:6f43421eaed79fe316a4b6"
};

// Web Client ID from Firebase Auth -> Sign-in method -> Google -> Web SDK configuration
const GOOGLE_CLIENT_ID = '842865109891-rndlbk6icdjj1bi3gdcqpor394ou811s.apps.googleusercontent.com';

const STORAGE_LIBRARY_KEY = 'delights_chords_library_v1';
const STORAGE_SONGS_KEY = 'delights_chords_songs_v1';
const STORAGE_SONG_PREFS_KEY = 'delights_chords_song_prefs_v1';
const STORAGE_PREFS_KEY = 'delights_chords_prefs_v3';
const STORAGE_OWNER_KEY = 'delights_chords_owner_v1';
const STORAGE_OWNER_META_KEY = 'delights_chords_owner_meta_v1';
const STORAGE_DIRTY_KEY = 'delights_chords_dirty_v1';
const STORAGE_DELETED_KEY = 'delights_chords_deleted_v1';
const STORAGE_DIRTY_PREFS_KEY = 'delights_chords_dirty_prefs_v1';

const VALID_STRUM_GRIDS = new Set(['auto', '8th', '16th', '3/4', '6/8']);
const VALID_TIME_SIGS = new Set(['4/4', '3/4', '6/8', '2/4']);
const EASY_OPEN_KEYS = new Set(['G', 'C', 'D', 'A', 'E', 'Am', 'Em', 'Dm']);

const EDITOR_KEY_NORMALIZE = {
  'D#': 'Eb', 'G#': 'Ab', 'A#': 'Bb',
  'Dbm': 'C#m', 'Gbm': 'F#m', 'A#m': 'Bbm', 'Abm': 'G#m',
  'Cb': 'B', 'Fb': 'E', 'B#': 'C', 'E#': 'F'
};

const KEY_SORT_ORDER = [
  'C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B',
  'Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'D#m', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Abm'
];

const TAB_STRINGS = ['e', 'B', 'G', 'D', 'A', 'E'];

// WeakMap cache so search never re-runs extractPlainLyrics regex on every keystroke
const songSearchCache = new WeakMap();

// ============================================================
// 2. APPLICATION STATE
// ============================================================
const state = {
  librarySongs: [],
  personalSongs: [],
  songPrefs: {}, // { [songId]: { transposeOffset?, capo?, scrollSpeed?, favorite?, updatedAt } }

  activeSource: 'library', // 'library' | 'personal'
  view: 'library', // 'library' | 'song' | 'editor' | 'chords' | 'tuner' | 'metronome'
  currentSongId: null,
  currentSongSource: null, // 'library' | 'personal'
  currentRenderedChords: [],
  directLibrarySong: null, // Fallback for ?lib=... before library snapshot arrives
  sharedSong: null,
  loadingSharedLink: false,
  savingSong: false,

  // Chords tab state (Browse | Practice)
  chordsMode: 'browse', // 'browse' | 'practice'
  chordLibRoot: 'C',
  chordLibCat: 'common', // 'common' | 'inKey' | 'extended' | 'slash' | 'all'
  chordLibKeyQual: 'major', // 'major' | 'minor'
  chordLibSearch: '',

  // Editor state
  editingSongId: null,
  editingOriginSource: null, // 'library' | 'personal' | null
  editorMode: 'text', // 'text' | 'tap' | 'preview'
  tapGranularity: 'word', // 'word' | 'syllable'
  tapActiveChord: 'G',
  tapUndoStack: [], // [{ content, lineIdx }]
  tapRedoStack: [], // [{ content, lineIdx }]
  edLastStrumGrid: 'auto',
  lastEditorUsedChordsSig: '',
  editorSnapshot: '',
  edSelStart: 0,
  edSelEnd: 0,

  // History & Modal navigation state
  historyDepth: 0,
  modalStack: [],
  modalHistoryOpen: false,
  ignoreNextPop: false,
  forceLibraryOnPop: false,
  openSongAfterPop: null,
  songMenuOpen: false,

  // Visual Tab Builder state
  tabCols: 16,
  tabGrid: [],
  tabSelRow: 0,
  tabSelCol: 0,
  tabStackMode: false,

  // Library filters
  search: '',
  onlyFav: false,
  selectedKey: '',
  selectedTag: '',
  sortBy: 'updated',

  // Performance view state
  viewTranspose: 0,
  viewCapo: 0,
  viewScrollSpeed: 35,
  showChordsBar: false,
  showStrumBar: false,
  songBpmMetroActive: false,

  // Chord modal state
  modalChordName: '',
  modalPositions: [],
  modalVoicingIndex: 0,

  // Auto-scroll & Hybrid Audio-Scroll state
  scrollMode: 'auto', // 'auto' | 'sound' | 'chord'
  scrolling: false,
  audioSoundActive: false,
  countdownTimer: null,
  scrollRaf: null,
  scrollLastTs: 0,
  scrollCarry: 0,
  scrollYieldUntil: 0,

  // Shared Wake Lock management
  wakeLock: null,
  wakeLockHolders: new Set(),

  // Offline pending sync queues
  dirtyIds: new Set(),
  deletedIds: new Set(),
  dirtyPrefIds: new Set(),
  flushingCloudSync: false,

  // User UI preferences (Chords strip, Strum strip & 3s countdown default to OFF)
  prefs: {
    fontSize: 17,
    showChordsBar: false,
    showStrumBar: false,
    countdown: false,
    capoTranspose: false,
    keepAwake: false,
    leftHanded: false
  },

  // Firebase & GIS runtime handles
  fbInitializing: false,
  fbReady: false,
  fbError: '',
  fb: null,
  auth: null,
  db: null,
  user: null,
  offlineUser: null,
  wasSignedIn: false,
  isAdmin: false,
  unsubAdmin: null,
  unsubLibrary: null,
  unsubPersonal: null,
  unsubPrefs: null,
  gisInitialized: false,
  gisRetryTimer: null,
  swRegistration: null,
  pendingAppReload: false
};

let confirmResolver = null;
let confirmSkipHistoryOnOk = false;
let lastBodyTapTime = 0;
let lastBodyTapX = 0;
let lastBodyTapY = 0;
let lyricSyncTimer = null;
let quickChipsTimer = null;
let lastQuotaWarnTs = 0;

// ============================================================
// 3. DOM HELPERS, ROLE CHECKS & CUSTOM CONFIRM
// ============================================================
const $ = id => document.getElementById(id);

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function blurEl(el) {
  if (el && typeof el.blur === 'function') {
    el.blur();
  }
}

function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.warn(`LocalStorage write failed for ${key}:`, err);
    const isQuota = err?.name === 'QuotaExceededError' || err?.code === 22 || err?.code === 1014;
    if (isQuota) {
      const now = Date.now();
      if (now - lastQuotaWarnTs > 8000) {
        lastQuotaWarnTs = now;
        showToast('Offline cache is full — cloud sync remains active; download a JSON backup in Settings.');
      }
    }
    return false;
  }
}

function setAuthStatus(msg = '') {
  const box = $('authStatusBox');
  if (!msg) {
    box.textContent = '';
    box.classList.add('hidden');
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function clearAuthInputs() {
  if ($('authEmail')) $('authEmail').value = '';
  if ($('authPassword')) $('authPassword').value = '';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isEditableTarget(target) {
  const el = target instanceof Element ? target : target?.parentElement;
  if (!el) return false;
  return Boolean(
    el.closest('textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="range"]):not([type="button"]):not([type="submit"])')
  );
}

function generateId() {
  if (crypto?.randomUUID) return crypto.randomUUID().slice(0, 12);
  return 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function getActiveUser() {
  return state.user || state.offlineUser;
}

function isSignedIn() {
  return Boolean(getActiveUser());
}

function isAdmin() {
  return Boolean(state.user && state.isAdmin);
}

function canEditSong(song) {
  if (!song || !isSignedIn() || state.sharedSong) return false;
  if (song.source === 'library') return isAdmin();
  return true;
}

function hasAnyStrumming(song) {
  return Boolean(song && (String(song.strumming || '').trim() || String(song.strummingHalf || '').trim()));
}

function hasPendingCloudSync() {
  return state.dirtyIds.size > 0 || state.deletedIds.size > 0 || state.dirtyPrefIds.size > 0;
}

function isSessionBusy() {
  return isEditorDirty() ||
    state.scrolling ||
    Boolean(state.countdownTimer) ||
    isAudioScrollRunning() ||
    isTunerRunning() ||
    isMetronomeRunning() ||
    isPracticeRunning();
}

function applyPendingReloadIfIdle() {
  if (!state.pendingAppReload || isSessionBusy()) return false;
  state.pendingAppReload = false;
  window.location.reload();
  return true;
}

function promptSignIn(message = 'Sign in to use this feature') {
  showToast(message);
  if (!isSettingsOpen()) {
    openModal('modalSettings');
  } else {
    $('authEmail')?.focus();
  }
}

function isFirebaseConfigured() {
  return Boolean(
    FIREBASE_CONFIG.apiKey &&
    !FIREBASE_CONFIG.apiKey.startsWith('YOUR_') &&
    FIREBASE_CONFIG.projectId &&
    !FIREBASE_CONFIG.projectId.startsWith('YOUR_')
  );
}

function isGoogleClientConfigured() {
  return Boolean(
    GOOGLE_CLIENT_ID &&
    !GOOGLE_CLIENT_ID.startsWith('YOUR_') &&
    GOOGLE_CLIENT_ID.includes('.apps.googleusercontent.com')
  );
}

function isSettingsOpen() {
  return !$('modalSettings').classList.contains('hidden');
}

function anyModalOpen() {
  return state.modalStack.length > 0;
}

function closeSongMenu() {
  if (!state.songMenuOpen) return;
  state.songMenuOpen = false;
  $('songMenuDropdown')?.classList.add('hidden');
  $('btnSongMenu')?.setAttribute('aria-expanded', 'false');
}

function toggleSongMenu() {
  state.songMenuOpen = !state.songMenuOpen;
  $('songMenuDropdown')?.classList.toggle('hidden', !state.songMenuOpen);
  $('btnSongMenu')?.setAttribute('aria-expanded', String(state.songMenuOpen));
}

function pushModalHistory() {
  if (state.modalHistoryOpen) return;
  try {
    history.pushState({ ...(history.state || { view: state.view }), _modal: true }, '');
    state.modalHistoryOpen = true;
  } catch {}
}

function syncSettingsFormFromPrefs() {
  if ($('prefShowChordsBar')) $('prefShowChordsBar').checked = Boolean(state.prefs.showChordsBar);
  if ($('prefShowStrumBar')) $('prefShowStrumBar').checked = Boolean(state.prefs.showStrumBar);
  if ($('prefCountdown')) $('prefCountdown').checked = Boolean(state.prefs.countdown);
  if ($('prefCapoTranspose')) $('prefCapoTranspose').checked = Boolean(state.prefs.capoTranspose);
  if ($('prefKeepAwake')) $('prefKeepAwake').checked = Boolean(state.prefs.keepAwake);
  if ($('prefLeftHanded')) $('prefLeftHanded').checked = Boolean(state.prefs.leftHanded);
}

function openModal(id) {
  closeSongMenu();
  if (!state.modalStack.includes(id)) {
    state.modalStack.push(id);
  }
  pushModalHistory();
  $(id).classList.remove('hidden');
  if (id === 'modalSettings') {
    syncSettingsFormFromPrefs();
    updateAuthUI();
  }
}

function closeModal(id, options = {}) {
  const { fromPop = false } = options;
  const idx = state.modalStack.lastIndexOf(id);
  if (idx >= 0) state.modalStack.splice(idx, 1);

  $(id).classList.add('hidden');
  if (id === 'modalSettings') {
    clearGisRetry();
  }

  if (fromPop) {
    state.modalHistoryOpen = false;
    if (state.modalStack.length > 0) {
      pushModalHistory();
    }
  } else if (state.modalHistoryOpen && state.modalStack.length === 0) {
    state.modalHistoryOpen = false;
    state.ignoreNextPop = true;
    history.back();
  }
}

function resolveConfirm(result, options = {}) {
  const { fromPop = false, skipHistory = false } = options;
  const idx = state.modalStack.lastIndexOf('modalConfirm');
  if (idx >= 0) state.modalStack.splice(idx, 1);
  $('modalConfirm').classList.add('hidden');

  const deferPopToCaller = Boolean(result) && confirmSkipHistoryOnOk && !fromPop && !skipHistory;
  confirmSkipHistoryOnOk = false;

  if (!skipHistory && !deferPopToCaller) {
    if (fromPop) {
      state.modalHistoryOpen = false;
      if (state.modalStack.length > 0) {
        pushModalHistory();
      }
    } else if (state.modalHistoryOpen && state.modalStack.length === 0) {
      state.modalHistoryOpen = false;
      state.ignoreNextPop = true;
      history.back();
    }
  } else if (deferPopToCaller) {
    state.modalHistoryOpen = false;
  }

  if (confirmResolver) {
    const fn = confirmResolver;
    confirmResolver = null;
    fn(Boolean(result));
  }
}

function showConfirm({ title = 'Confirm', message = '', okText = 'Confirm', danger = true, skipHistoryOnOk = false } = {}) {
  closeSongMenu();
  if (confirmResolver) resolveConfirm(false, { skipHistory: true });
  $('confirmModalTitle').textContent = title;
  $('confirmModalMessage').textContent = message;
  const okBtn = $('btnConfirmOk');
  okBtn.textContent = okText;
  okBtn.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;

  confirmSkipHistoryOnOk = Boolean(skipHistoryOnOk);
  if (!state.modalStack.includes('modalConfirm')) {
    state.modalStack.push('modalConfirm');
  }
  pushModalHistory();
  $('modalConfirm').classList.remove('hidden');

  return new Promise(resolve => {
    confirmResolver = resolve;
  });
}

function closeTopModal(options = {}) {
  if (!state.modalStack.length) return false;
  const topId = state.modalStack[state.modalStack.length - 1];
  if (topId === 'modalConfirm') {
    resolveConfirm(false, options);
  } else {
    closeModal(topId, options);
  }
  return true;
}

function closeAllModals(options = {}) {
  const { fromPop = false } = options;
  closeSongMenu();
  resolveConfirm(false, { skipHistory: true });
  for (const id of ['modalChord', 'modalPaste', 'modalShare', 'modalSettings', 'modalTabBuilder']) {
    $(id).classList.add('hidden');
  }
  state.modalStack = [];
  clearGisRetry();

  if (state.modalHistoryOpen) {
    state.modalHistoryOpen = false;
    if (!fromPop) {
      state.ignoreNextPop = true;
      history.back();
    }
  }
}

function normalizeEditorKey(key) {
  const clean = String(key || 'G').trim();
  const normalized = EDITOR_KEY_NORMALIZE[clean] || clean;
  const select = $('edKey');
  if (select && !Array.from(select.options).some(o => o.value === normalized)) {
    return 'G';
  }
  return normalized;
}

function setEditorTuningValue(rawTuning) {
  const select = $('edTuning');
  if (!select) return;

  select.querySelectorAll('option[data-custom-tuning="1"]').forEach(o => o.remove());

  const clean = String(rawTuning || 'Standard').trim() || 'Standard';
  const matchedKey = matchTuningPresetKey(clean);
  const canonicalValue = matchedKey && TUNING_PRESETS[matchedKey]
    ? TUNING_PRESETS[matchedKey].label
    : clean;

  const hasOption = Array.from(select.options).some(o => o.value === canonicalValue);
  if (hasOption) {
    select.value = canonicalValue;
  } else {
    const opt = document.createElement('option');
    opt.value = clean;
    opt.textContent = `${clean} (Custom)`;
    opt.dataset.customTuning = '1';
    select.appendChild(opt);
    select.value = clean;
  }
}

function splitGraphemes(str) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(str), s => s.segment);
  }
  return Array.from(str);
}

function clearUrlQueryIfPresent() {
  if (window.location.search) {
    history.replaceState({ view: state.view }, '', window.location.pathname);
  }
}

// ============================================================
// 4. LOCAL STORAGE, PREFERENCES & SONG NORMALIZATION
// ============================================================
function normalizeSong(raw = {}, fallbackSource = 'personal') {
  const grid = VALID_STRUM_GRIDS.has(raw.strumGrid) ? raw.strumGrid : 'auto';
  const timeSig = VALID_TIME_SIGS.has(raw.timeSig) ? raw.timeSig : '4/4';
  return {
    id: String(raw.id || generateId()),
    source: raw.source === 'library' ? 'library' : fallbackSource,
    title: String(raw.title || 'Untitled Song').trim(),
    artist: String(raw.artist || '').trim(),
    tags: Array.isArray(raw.tags)
      ? raw.tags.map(t => String(t).trim()).filter(Boolean)
      : [],
    favorite: Boolean(raw.favorite),
    key: String(raw.key || 'G').trim(),
    capo: Math.max(0, Math.min(11, Number(raw.capo) || 0)),
    transposeOffset: Math.max(-11, Math.min(11, Number(raw.transposeOffset) || 0)),
    bpm: raw.bpm ? Number(raw.bpm) : null,
    timeSig,
    strumming: String(raw.strumming || '').trim(),
    strummingHalf: String(raw.strummingHalf || '').trim(),
    strumGrid: grid,
    tuning: String(raw.tuning || 'Standard').trim() || 'Standard',
    notes: String(raw.notes || '').trim(),
    scrollSpeed: Math.max(1, Math.min(100, Number(raw.scrollSpeed) || 35)),
    content: String(raw.content || ''),
    isPublic: Boolean(raw.isPublic),
    updatedAt: Number(raw.updatedAt) || Date.now()
  };
}

function getSongSearchHaystack(song) {
  let hay = songSearchCache.get(song);
  if (hay === undefined) {
    hay = [
      song.title,
      song.artist,
      song.tags.join(' '),
      extractPlainLyrics(song.content)
    ].join(' ').toLowerCase();
    songSearchCache.set(song, hay);
  }
  return hay;
}

function getEffectiveSongPrefs(song, prefsMap = state.songPrefs) {
  const signedIn = isSignedIn();
  const userPref = signedIn ? prefsMap[song.id] : null;
  return {
    transposeOffset: userPref && userPref.transposeOffset !== undefined
      ? Number(userPref.transposeOffset) || 0
      : (song.transposeOffset || 0),
    capo: userPref && userPref.capo !== undefined
      ? Number(userPref.capo) || 0
      : (song.capo || 0),
    scrollSpeed: userPref && userPref.scrollSpeed !== undefined
      ? Math.max(1, Math.min(100, Number(userPref.scrollSpeed) || 35))
      : (song.scrollSpeed || 35),
    favorite: Boolean(
      signedIn
        ? (userPref && userPref.favorite !== undefined ? userPref.favorite : (song.source === 'personal' ? song.favorite : false))
        : false
    )
  };
}

function hasSavedPersonalOverride(songId) {
  if (!isSignedIn()) return false;
  const p = state.songPrefs[songId];
  if (!p) return false;
  return p.transposeOffset !== undefined || p.capo !== undefined || p.scrollSpeed !== undefined;
}

function loadLocalData() {
  try {
    const rawLib = localStorage.getItem(STORAGE_LIBRARY_KEY);
    if (rawLib) {
      const parsed = JSON.parse(rawLib);
      if (Array.isArray(parsed)) state.librarySongs = parsed.map(s => normalizeSong(s, 'library'));
    }
  } catch (e) {
    console.warn('Could not read cached library songs:', e);
  }

  try {
    const rawPrefs = localStorage.getItem(STORAGE_PREFS_KEY);
    if (rawPrefs) {
      state.prefs = { ...state.prefs, ...JSON.parse(rawPrefs) };
    } else {
      const legacyRaw = localStorage.getItem('delights_chords_prefs_v2') || localStorage.getItem('delights_chords_prefs_v1');
      if (legacyRaw) {
        const parsedLegacy = JSON.parse(legacyRaw);
        if (parsedLegacy.fontSize) state.prefs.fontSize = parsedLegacy.fontSize;
        if (typeof parsedLegacy.showChordsBar === 'boolean') state.prefs.showChordsBar = parsedLegacy.showChordsBar;
        if (typeof parsedLegacy.capoTranspose === 'boolean') state.prefs.capoTranspose = parsedLegacy.capoTranspose;
      }
      savePrefs();
    }
  } catch (e) {
    console.warn('Could not read local prefs:', e);
  }

  try {
    const rawDirty = JSON.parse(localStorage.getItem(STORAGE_DIRTY_KEY) || '[]');
    if (Array.isArray(rawDirty)) state.dirtyIds = new Set(rawDirty);
    const rawDeleted = JSON.parse(localStorage.getItem(STORAGE_DELETED_KEY) || '[]');
    if (Array.isArray(rawDeleted)) state.deletedIds = new Set(rawDeleted);
    const rawDirtyPrefs = JSON.parse(localStorage.getItem(STORAGE_DIRTY_PREFS_KEY) || '[]');
    if (Array.isArray(rawDirtyPrefs)) state.dirtyPrefIds = new Set(rawDirtyPrefs);
  } catch (e) {
    console.warn('Could not read pending sync queues:', e);
  }

  applyFontSize();
  syncSettingsFormFromPrefs();
}

function loadCachedUserSongs() {
  try {
    const rawSongs = localStorage.getItem(STORAGE_SONGS_KEY);
    if (rawSongs) {
      const parsed = JSON.parse(rawSongs);
      if (Array.isArray(parsed)) state.personalSongs = parsed.map(s => normalizeSong(s, 'personal'));
    }
  } catch (e) {
    console.warn('Could not read local personal songs:', e);
  }

  try {
    const rawSongPrefs = localStorage.getItem(STORAGE_SONG_PREFS_KEY);
    if (rawSongPrefs) {
      const parsed = JSON.parse(rawSongPrefs);
      if (parsed && typeof parsed === 'object') state.songPrefs = parsed;
    }
  } catch (e) {
    console.warn('Could not read local song prefs:', e);
  }
}

function clearLocalUserCache() {
  state.personalSongs = [];
  state.songPrefs = {};
  state.dirtyIds.clear();
  state.deletedIds.clear();
  state.dirtyPrefIds.clear();
  try {
    localStorage.removeItem(STORAGE_SONGS_KEY);
    localStorage.removeItem(STORAGE_SONG_PREFS_KEY);
    localStorage.removeItem(STORAGE_OWNER_KEY);
    localStorage.removeItem(STORAGE_OWNER_META_KEY);
    localStorage.removeItem(STORAGE_DIRTY_KEY);
    localStorage.removeItem(STORAGE_DELETED_KEY);
    localStorage.removeItem(STORAGE_DIRTY_PREFS_KEY);
  } catch {}
}

function saveLocalLibrary() {
  safeLocalStorageSet(STORAGE_LIBRARY_KEY, JSON.stringify(state.librarySongs));
}

function saveLocalPersonalSongs() {
  safeLocalStorageSet(STORAGE_SONGS_KEY, JSON.stringify(state.personalSongs));
}

function saveLocalSongPrefs() {
  safeLocalStorageSet(STORAGE_SONG_PREFS_KEY, JSON.stringify(state.songPrefs));
}

function savePendingQueues() {
  safeLocalStorageSet(STORAGE_DIRTY_KEY, JSON.stringify(Array.from(state.dirtyIds)));
  safeLocalStorageSet(STORAGE_DELETED_KEY, JSON.stringify(Array.from(state.deletedIds)));
  safeLocalStorageSet(STORAGE_DIRTY_PREFS_KEY, JSON.stringify(Array.from(state.dirtyPrefIds)));
}

function savePrefs() {
  safeLocalStorageSet(STORAGE_PREFS_KEY, JSON.stringify(state.prefs));
}

function getStoredOwnerUid() {
  try {
    return localStorage.getItem(STORAGE_OWNER_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredOwnerUid(uid) {
  try {
    if (uid) safeLocalStorageSet(STORAGE_OWNER_KEY, uid);
    else localStorage.removeItem(STORAGE_OWNER_KEY);
  } catch {}
}

function getStoredOwnerMeta() {
  try {
    const raw = localStorage.getItem(STORAGE_OWNER_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.uid) return parsed;
    }
    const uid = getStoredOwnerUid();
    if (uid) return { uid, email: 'Offline Account', displayName: '' };
  } catch {}
  return null;
}

function setStoredOwnerMeta(user) {
  try {
    if (user && user.uid) {
      safeLocalStorageSet(STORAGE_OWNER_META_KEY, JSON.stringify({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || ''
      }));
    } else {
      localStorage.removeItem(STORAGE_OWNER_META_KEY);
    }
  } catch {}
}

function applyFontSize() {
  const num = Number(state.prefs.fontSize);
  const clamped = Math.max(12, Math.min(28, Number.isFinite(num) ? num : 17));
  state.prefs.fontSize = clamped;
  document.documentElement.style.setProperty('--sheet-font-size', `${clamped}px`);
  if ($('fontSizeVal')) $('fontSizeVal').textContent = String(clamped);
}

function syncSpeedControlsUI() {
  const num = Number(state.viewScrollSpeed);
  const val = Math.max(1, Math.min(100, Number.isFinite(num) ? Math.round(num) : 35));
  state.viewScrollSpeed = val;
  if ($('scrollSpeedVal')) $('scrollSpeedVal').textContent = String(val);
  const slider = $('scrollSpeedSlider');
  if (slider) {
    slider.value = String(val);
    const pct = ((val - 1) / 99) * 100;
    slider.style.setProperty('--speed-pct', `${pct.toFixed(2)}%`);
  }
}

// ============================================================
// 5. FIREBASE INIT, DIRECT GIS AUTH & BATCHED FIRESTORE SYNC
// ============================================================
async function commitBatchOps(ops) {
  if (!ops.length || !state.fbReady || !state.user) return [];
  const { writeBatch } = state.fb.fsMod;
  const CHUNK = 400;
  const committed = [];

  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const batch = writeBatch(state.db);
    for (const op of slice) {
      if (op.type === 'delete') batch.delete(op.ref);
      else batch.set(op.ref, op.data);
    }
    try {
      await batch.commit();
      committed.push(...slice);
    } catch (e) {
      console.warn('Batch sync commit skipped:', e);
    }
  }
  return committed;
}

async function initFirebase() {
  if (state.fbReady || state.fbInitializing) return;

  if (!isFirebaseConfigured()) {
    $('firebaseUnconfiguredNotice').classList.remove('hidden');
    $('authSignedOut').classList.add('hidden');
    $('authSignedIn').classList.add('hidden');
    updateSyncPill();
    return;
  }

  state.fbInitializing = true;
  $('firebaseUnconfiguredNotice').classList.add('hidden');
  updateAuthUI();

  try {
    const [appMod, authMod, fsMod] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js')
    ]);

    const app = appMod.initializeApp(FIREBASE_CONFIG);
    const auth = authMod.getAuth(app);

    let db;
    try {
      db = fsMod.initializeFirestore(app, {
        localCache: fsMod.persistentLocalCache({
          tabManager: fsMod.persistentMultipleTabManager()
        })
      });
    } catch {
      db = fsMod.getFirestore(app);
    }

    state.fb = { authMod, fsMod };
    state.auth = auth;
    state.db = db;
    state.fbReady = true;
    state.fbError = '';
    setAuthStatus('');

    startLibrarySync();

    authMod.onAuthStateChanged(auth, async user => {
      const signedOutFromSession = !user && state.wasSignedIn;
      state.user = user || null;
      state.offlineUser = null;
      state.isAdmin = false;
      updateAuthUI();
      updateSyncPill();

      if (user) {
        state.wasSignedIn = true;
        setStoredOwnerMeta(user);
        setAuthStatus('');
        clearAuthInputs();
        loadCachedUserSongs();
        startAdminCheck(user.uid);
        await startPersonalSync(user.uid);
        startUserPrefsSync(user.uid);

        if (state.view === 'library') {
          renderLibrary();
        } else if (state.view === 'song') {
          updateHeaderActions();
          const active = getActiveSong();
          if (active) renderSongView(active, false);
        }
      } else {
        stopAdminCheck();
        stopPersonalSync();
        if (signedOutFromSession) {
          clearLocalUserCache();
          state.wasSignedIn = false;
        } else {
          state.personalSongs = [];
          state.songPrefs = {};
          setStoredOwnerMeta(null);
        }
        state.onlyFav = false;
        $('btnFilterFav').classList.remove('active');
        $('btnFilterFav').setAttribute('aria-pressed', 'false');

        if (state.loadingSharedLink) {
          updateAuthUI();
          return;
        }

        if (state.view === 'editor') {
          state.editorSnapshot = '';
          setView('library');
        } else if (state.view === 'song') {
          const active = getActiveSong();
          if (active && (active.source === 'library' || state.sharedSong)) {
            updateHeaderActions();
            renderSongView(active, false);
          } else {
            state.currentSongId = null;
            state.currentSongSource = null;
            setView('library');
          }
        } else if (state.view === 'library') {
          renderLibrary();
        } else {
          updateBottomNavUI();
        }
      }
    });
  } catch (err) {
    console.warn('Firebase init failed:', err);
    state.fbError = err?.message || 'Could not connect to Firebase.';

    const cachedOwner = getStoredOwnerMeta();
    if (cachedOwner) {
      state.offlineUser = cachedOwner;
      loadCachedUserSongs();
      setAuthStatus('Offline mode: showing cached My Songs. Changes will sync when you reconnect.');
      if (state.view === 'library') renderLibrary();
    } else {
      setAuthStatus(`Cloud Sync unavailable: ${state.fbError}`);
    }

    updateAuthUI();
    updateSyncPill();
  } finally {
    state.fbInitializing = false;
  }
}

function stopAdminCheck() {
  if (state.unsubAdmin) {
    state.unsubAdmin();
    state.unsubAdmin = null;
  }
}

function startAdminCheck(uid) {
  stopAdminCheck();
  const { doc, onSnapshot } = state.fb.fsMod;
  const ref = doc(state.db, 'admins', uid);

  state.unsubAdmin = onSnapshot(ref, snap => {
    const nextAdmin = snap.exists();
    if (state.isAdmin !== nextAdmin) {
      state.isAdmin = nextAdmin;
      updateAuthUI();
      updateSyncPill();

      if (state.view === 'library') {
        renderLibrary();
      } else if (state.view === 'song') {
        updateHeaderActions();
        const active = getActiveSong();
        if (active) renderSongView(active, false);
      } else if (state.view === 'editor' && !nextAdmin && state.editingOriginSource === 'library') {
        state.editorSnapshot = '';
        showToast('Admin access required to edit Library songs');
        setView('library');
      }
    }
  }, err => {
    console.warn('Admin status check skipped:', err?.code || err?.message);
    state.isAdmin = false;
    updateAuthUI();
    updateSyncPill();
  });
}

function clearGisRetry() {
  if (state.gisRetryTimer) {
    clearInterval(state.gisRetryTimer);
    state.gisRetryTimer = null;
  }
}

function reloadGisScript() {
  if (document.querySelector('script[data-gis-reload="1"]')) return;
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.defer = true;
  s.dataset.gisReload = '1';
  document.head.appendChild(s);
}

function renderGoogleButton() {
  clearGisRetry();
  const container = $('gisBtnContainer');
  if (!container || isSignedIn() || !isFirebaseConfigured() || !isSettingsOpen()) return;

  if (window.location.protocol === 'file:') {
    container.innerHTML = '';
    setAuthStatus('Google Sign-In requires https:// (GitHub Pages) or http://localhost — it cannot run from file://.');
    return;
  }

  if (!isGoogleClientConfigured()) {
    container.innerHTML = '';
    setAuthStatus('Set GOOGLE_CLIENT_ID in core.js (your Firebase Web Client ID) to show the Google Sign-In button.');
    return;
  }

  const mount = () => {
    if (!window.google?.accounts?.id) return false;
    if (!isSettingsOpen() || isSignedIn()) return true;

    try {
      if (!state.gisInitialized) {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGisCredential,
          auto_select: false
        });
        state.gisInitialized = true;
      }

      container.innerHTML = '';
      const width = Math.min(280, Math.max(200, Math.floor(container.clientWidth) || 260));
      window.google.accounts.id.renderButton(container, {
        theme: 'filled_black',
        size: 'large',
        width,
        text: 'continue_with'
      });

      if (!state.fbError) setAuthStatus('');
      return true;
    } catch (err) {
      console.error('GIS renderButton failed:', err);
      setAuthStatus(`Google Sign-In button error: ${err.message}`);
      return true;
    }
  };

  if (mount()) return;

  container.innerHTML = '<span class="modal-hint">Loading Google Sign-In…</span>';
  let attempts = 0;
  state.gisRetryTimer = setInterval(() => {
    attempts++;
    if (mount()) {
      clearGisRetry();
      return;
    }
    if (attempts >= 20) {
      clearGisRetry();
      container.innerHTML = '<button type="button" id="btnRetryGis" class="btn btn-ghost btn-sm">Retry Google Sign-In</button>';
      $('btnRetryGis')?.addEventListener('click', () => {
        reloadGisScript();
        renderGoogleButton();
      });
      setAuthStatus('Google Sign-In script took too long to load. Check your connection or use Email & Password below.');
    }
  }, 400);
}

async function handleGisCredential(response) {
  if (!response?.credential) {
    setAuthStatus('Google Sign-In did not return a credential.');
    return;
  }
  if (!state.fbReady) {
    setAuthStatus('Firebase is still connecting. Please try again in a moment.');
    return;
  }

  try {
    setAuthStatus('');
    const { GoogleAuthProvider, signInWithCredential } = state.fb.authMod;
    const cred = GoogleAuthProvider.credential(response.credential);
    await signInWithCredential(state.auth, cred);
    showToast('Signed in with Google');
    closeModal('modalSettings');
  } catch (err) {
    console.error('GIS sign-in error:', err);
    const code = err?.code || err?.message || 'Unknown error';
    setAuthStatus(`Google Sign-In failed (${code}). Check Firebase Authorized Domains and Google Cloud Authorized JavaScript Origins.`);
    showToast('Google sign-in failed');
  }
}

function updateAdminToolsUI() {
  const admin = isAdmin();
  $('adminToolsSection').classList.toggle('hidden', !admin);
  if (admin) {
    const n = state.librarySongs.length;
    $('adminLibraryStat').textContent = `${n} song${n === 1 ? '' : 's'} currently published in Public Library`;
  }
}

function updateAuthUI() {
  const configured = isFirebaseConfigured();
  const activeUser = getActiveUser();
  const signedIn = Boolean(activeUser);
  const admin = isAdmin();

  $('firebaseUnconfiguredNotice').classList.toggle('hidden', configured);
  $('authSignedOut').classList.toggle('hidden', !configured || signedIn);
  $('authSignedIn').classList.toggle('hidden', !configured || !signedIn);
  updateAdminToolsUI();
  updateHeaderActions();

  if (signedIn) {
    clearGisRetry();
    $('userEmailDisplay').textContent = activeUser.email || activeUser.displayName || 'Signed In';
    if (state.offlineUser && !state.user) {
      $('userRoleSub').textContent = 'Offline cache active — will sync when online';
    } else {
      $('userRoleSub').textContent = admin
        ? 'Admin — can manage Library & My Songs'
        : 'Signed in — personal songs & preferences synced';
    }
  } else if (configured && isSettingsOpen()) {
    requestAnimationFrame(() => renderGoogleButton());
  }
}

function updateSyncPill() {
  const pill = $('syncStatusPill');
  if (!isFirebaseConfigured()) {
    pill.textContent = 'Local Mode';
    pill.classList.remove('online');
  } else if (state.offlineUser && !state.user) {
    pill.textContent = 'Offline Cache';
    pill.classList.remove('online');
  } else if (!state.fbReady) {
    pill.textContent = state.fbError ? 'Offline' : 'Connecting…';
    pill.classList.remove('online');
  } else if (!navigator.onLine) {
    pill.textContent = 'Offline Cache';
    pill.classList.remove('online');
  } else if (!state.user) {
    pill.textContent = 'Guest View';
    pill.classList.remove('online');
  } else {
    pill.textContent = isAdmin() ? 'Admin Synced' : 'Cloud Synced';
    pill.classList.add('online');
  }
}

function applyRemoteSongControlSync(prevSong, updated) {
  let controlsChanged = false;
  if (prevSong) {
    const prevEff = getEffectiveSongPrefs(prevSong);
    const nextEff = getEffectiveSongPrefs(updated);
    if (state.viewScrollSpeed === prevEff.scrollSpeed && nextEff.scrollSpeed !== prevEff.scrollSpeed) {
      state.viewScrollSpeed = nextEff.scrollSpeed;
      controlsChanged = true;
    }
    if (state.viewCapo === prevEff.capo && nextEff.capo !== prevEff.capo) {
      state.viewCapo = nextEff.capo;
      controlsChanged = true;
    }
    if (state.viewTranspose === prevEff.transposeOffset && nextEff.transposeOffset !== prevEff.transposeOffset) {
      state.viewTranspose = nextEff.transposeOffset;
      controlsChanged = true;
    }
  }
  return controlsChanged;
}

function startLibrarySync() {
  if (state.unsubLibrary) {
    state.unsubLibrary();
    state.unsubLibrary = null;
  }
  const { collection, onSnapshot } = state.fb.fsMod;
  const colRef = collection(state.db, 'library_songs');

  state.unsubLibrary = onSnapshot(colRef, snap => {
    const prevLibMap = new Map(state.librarySongs.map(s => [s.id, s]));
    const list = [];
    snap.forEach(d => list.push(normalizeSong({ id: d.id, ...d.data(), source: 'library' }, 'library')));
    state.librarySongs = list;
    saveLocalLibrary();
    updateAdminToolsUI();
    updateBottomNavUI();

    if (state.directLibrarySong && list.some(s => s.id === state.directLibrarySong.id)) {
      state.directLibrarySong = null;
    }

    if (state.view === 'library') {
      renderLibrary();
    } else if (state.view === 'song' && !state.sharedSong && state.currentSongSource === 'library' && state.currentSongId) {
      const updated = getSongById(state.currentSongId, 'library');
      if (updated) {
        const controlsChanged = applyRemoteSongControlSync(prevLibMap.get(updated.id), updated);
        renderSongView(updated, controlsChanged);
      } else {
        state.currentSongId = null;
        state.currentSongSource = null;
        state.directLibrarySong = null;
        showToast('Library song was removed');
        setView('library');
      }
    }
  }, err => {
    console.warn('Library listener error:', err);
  });
}

function stopPersonalSync() {
  if (state.unsubPersonal) {
    state.unsubPersonal();
    state.unsubPersonal = null;
  }
  if (state.unsubPrefs) {
    state.unsubPrefs();
    state.unsubPrefs = null;
  }
}

async function flushPendingCloudSync() {
  if (state.flushingCloudSync || !state.fbReady || !state.user || !hasPendingCloudSync()) return;
  state.flushingCloudSync = true;
  try {
    const uid = state.user.uid;
    const { doc } = state.fb.fsMod;
    const ops = [];

    for (const id of Array.from(state.deletedIds)) {
      ops.push({
        queue: 'deleted',
        id,
        type: 'delete',
        ref: doc(state.db, 'users', uid, 'songs', id)
      });
    }

    for (const id of Array.from(state.dirtyIds)) {
      const song = getSongById(id, 'personal');
      if (!song) {
        state.dirtyIds.delete(id);
        continue;
      }
      ops.push({
        queue: 'dirty',
        id,
        type: 'set',
        ref: doc(state.db, 'users', uid, 'songs', song.id),
        data: song
      });
    }

    for (const songId of Array.from(state.dirtyPrefIds)) {
      const prefDoc = state.songPrefs[songId];
      const ref = doc(state.db, 'users', uid, 'song_prefs', songId);
      if (prefDoc && Object.keys(prefDoc).length > 0) {
        ops.push({ queue: 'pref', id: songId, type: 'set', ref, data: prefDoc });
      } else {
        ops.push({ queue: 'pref', id: songId, type: 'delete', ref });
      }
    }

    const committed = await commitBatchOps(ops);
    for (const op of committed) {
      if (op.queue === 'deleted') state.deletedIds.delete(op.id);
      else if (op.queue === 'dirty') state.dirtyIds.delete(op.id);
      else if (op.queue === 'pref') state.dirtyPrefIds.delete(op.id);
    }
    savePendingQueues();
  } finally {
    state.flushingCloudSync = false;
  }
}

async function startPersonalSync(uid) {
  if (state.unsubPersonal) {
    state.unsubPersonal();
    state.unsubPersonal = null;
  }
  const { collection, onSnapshot, doc } = state.fb.fsMod;
  const colRef = collection(state.db, 'users', uid, 'songs');

  const prevOwner = getStoredOwnerUid();
  const isDifferentAccount = Boolean(prevOwner && prevOwner !== uid);
  const isFirstCloudLogin = !prevOwner;

  if (isDifferentAccount) {
    state.personalSongs = [];
    state.songPrefs = {};
    state.dirtyIds.clear();
    state.deletedIds.clear();
    state.dirtyPrefIds.clear();
    saveLocalPersonalSongs();
    saveLocalSongPrefs();
    savePendingQueues();
  }

  const localBeforeSync = isDifferentAccount ? [] : [...state.personalSongs];
  setStoredOwnerUid(uid);

  let firstSnap = true;
  state.unsubPersonal = onSnapshot(colRef, async snap => {
    const prevPersonalMap = new Map(state.personalSongs.map(s => [s.id, s]));
    const cloudMap = new Map();
    snap.forEach(d => cloudMap.set(d.id, normalizeSong({ id: d.id, ...d.data(), source: 'personal' }, 'personal')));

    if (firstSnap) {
      firstSnap = false;
      const mergeOps = [];

      for (const delId of Array.from(state.deletedIds)) {
        if (cloudMap.has(delId)) {
          cloudMap.delete(delId);
          mergeOps.push({
            queue: 'deleted',
            id: delId,
            type: 'delete',
            ref: doc(state.db, 'users', uid, 'songs', delId)
          });
        } else {
          state.deletedIds.delete(delId);
        }
      }

      for (const localSong of localBeforeSync) {
        if (state.deletedIds.has(localSong.id)) continue;
        const cloudSong = cloudMap.get(localSong.id);
        const shouldPush =
          (isFirstCloudLogin && !cloudSong) ||
          (state.dirtyIds.has(localSong.id) && (!cloudSong || localSong.updatedAt >= cloudSong.updatedAt));

        if (shouldPush) {
          cloudMap.set(localSong.id, localSong);
          mergeOps.push({
            queue: 'dirty',
            id: localSong.id,
            type: 'set',
            ref: doc(state.db, 'users', uid, 'songs', localSong.id),
            data: localSong
          });
        } else if (state.dirtyIds.has(localSong.id)) {
          state.dirtyIds.delete(localSong.id);
        }
      }

      if (mergeOps.length) {
        const committed = await commitBatchOps(mergeOps);
        for (const op of committed) {
          if (op.queue === 'deleted') state.deletedIds.delete(op.id);
          else if (op.queue === 'dirty') state.dirtyIds.delete(op.id);
        }
      }
      savePendingQueues();
    } else {
      for (const delId of state.deletedIds) {
        cloudMap.delete(delId);
      }
      for (const dirtyId of state.dirtyIds) {
        const localSong = state.personalSongs.find(s => s.id === dirtyId);
        if (!localSong) continue;
        const cloudSong = cloudMap.get(dirtyId);
        if (!cloudSong || localSong.updatedAt >= cloudSong.updatedAt) {
          cloudMap.set(dirtyId, localSong);
        }
      }
    }

    state.personalSongs = Array.from(cloudMap.values());
    saveLocalPersonalSongs();
    updateBottomNavUI();

    if (!snap.metadata?.fromCache && hasPendingCloudSync()) {
      flushPendingCloudSync();
    }

    if (state.view === 'library') {
      renderLibrary();
    } else if (state.view === 'song' && !state.sharedSong && state.currentSongSource === 'personal' && state.currentSongId) {
      const updated = getSongById(state.currentSongId, 'personal');
      if (updated) {
        const controlsChanged = applyRemoteSongControlSync(prevPersonalMap.get(updated.id), updated);
        renderSongView(updated, controlsChanged);
      } else {
        state.currentSongId = null;
        state.currentSongSource = null;
        showToast('Song was deleted on another device');
        setView('library');
      }
    }
  }, err => {
    console.warn('Personal sync error:', err);
    setAuthStatus(`Sync error: ${err?.code || err?.message}`);
  });
}

function startUserPrefsSync(uid) {
  if (state.unsubPrefs) {
    state.unsubPrefs();
    state.unsubPrefs = null;
  }
  const { collection, onSnapshot, doc } = state.fb.fsMod;
  const colRef = collection(state.db, 'users', uid, 'song_prefs');

  let firstSnap = true;
  state.unsubPrefs = onSnapshot(colRef, async snap => {
    const prevPrefs = state.songPrefs;
    const nextPrefs = {};
    snap.forEach(d => {
      nextPrefs[d.id] = d.data() || {};
    });

    const mergeOps = [];
    for (const songId of Array.from(state.dirtyPrefIds)) {
      const localPref = prevPrefs[songId];
      const cloudPref = nextPrefs[songId];
      const localTs = Number(localPref?.updatedAt) || 0;
      const cloudTs = Number(cloudPref?.updatedAt) || 0;

      if (!cloudPref || localTs >= cloudTs) {
        if (localPref && Object.keys(localPref).length > 0) {
          nextPrefs[songId] = localPref;
        } else {
          delete nextPrefs[songId];
        }

        if (firstSnap) {
          const ref = doc(state.db, 'users', uid, 'song_prefs', songId);
          if (localPref && Object.keys(localPref).length > 0) {
            mergeOps.push({ id: songId, type: 'set', ref, data: localPref });
          } else {
            mergeOps.push({ id: songId, type: 'delete', ref });
          }
        }
      } else if (firstSnap) {
        state.dirtyPrefIds.delete(songId);
      }
    }

    if (firstSnap) {
      firstSnap = false;
      if (mergeOps.length) {
        const committed = await commitBatchOps(mergeOps);
        for (const op of committed) state.dirtyPrefIds.delete(op.id);
      }
      savePendingQueues();
    }

    const active = state.view === 'song' && !state.sharedSong ? getActiveSong() : null;
    const prevEff = active ? getEffectiveSongPrefs(active, prevPrefs) : null;

    state.songPrefs = nextPrefs;
    saveLocalSongPrefs();

    if (!snap.metadata?.fromCache && hasPendingCloudSync()) {
      flushPendingCloudSync();
    }

    if (state.view === 'library') {
      renderLibrary();
    } else if (active && prevEff) {
      const nextEff = getEffectiveSongPrefs(active, nextPrefs);
      let sheetAffected = false;
      let speedAffected = false;

      if (state.viewTranspose === prevEff.transposeOffset && nextEff.transposeOffset !== prevEff.transposeOffset) {
        state.viewTranspose = nextEff.transposeOffset;
        sheetAffected = true;
      }
      if (state.viewCapo === prevEff.capo && nextEff.capo !== prevEff.capo) {
        state.viewCapo = nextEff.capo;
        sheetAffected = true;
      }
      if (state.viewScrollSpeed === prevEff.scrollSpeed && nextEff.scrollSpeed !== prevEff.scrollSpeed) {
        state.viewScrollSpeed = nextEff.scrollSpeed;
        speedAffected = true;
      }

      if (sheetAffected) {
        renderSongView(active, true);
      } else {
        if (speedAffected) syncSpeedControlsUI();
        syncSongFavButtonUI(active);
        updateSaveViewPrefsButton(active);
      }
    }
  }, err => {
    console.warn('Prefs sync error:', err);
  });
}

async function persistSong(song, targetSource = 'personal') {
  if (!isSignedIn()) {
    promptSignIn('Sign in to save songs');
    return null;
  }

  const dest = targetSource === 'library' && isAdmin() ? 'library' : 'personal';
  const clean = normalizeSong({
    ...song,
    source: dest,
    isPublic: dest === 'library' ? false : Boolean(song.isPublic),
    updatedAt: Date.now()
  }, dest);

  if (dest === 'library') {
    if (!state.fbReady || !state.user) {
      throw new Error('Cloud connection required to update Library');
    }
    const { doc, setDoc } = state.fb.fsMod;
    await setDoc(doc(state.db, 'library_songs', clean.id), clean);

    const idx = state.librarySongs.findIndex(s => s.id === clean.id);
    if (idx >= 0) state.librarySongs[idx] = clean;
    else state.librarySongs.unshift(clean);
    saveLocalLibrary();
    updateAdminToolsUI();
    updateBottomNavUI();
    return clean;
  }

  const idx = state.personalSongs.findIndex(s => s.id === clean.id);
  if (idx >= 0) state.personalSongs[idx] = clean;
  else state.personalSongs.unshift(clean);

  state.dirtyIds.add(clean.id);
  state.deletedIds.delete(clean.id);
  saveLocalPersonalSongs();
  savePendingQueues();
  updateBottomNavUI();

  if (state.fbReady && state.user) {
    try {
      const { doc, setDoc } = state.fb.fsMod;
      await setDoc(doc(state.db, 'users', state.user.uid, 'songs', clean.id), clean);
      state.dirtyIds.delete(clean.id);
      savePendingQueues();
    } catch (e) {
      console.warn('Queued personal cloud save:', e);
    }
  }
  return clean;
}

async function persistLibraryDefaultSpeed(song, scrollSpeed) {
  if (!isAdmin() || song.source !== 'library') return false;
  if (!state.fbReady || !state.user) {
    throw new Error('Cloud connection required to update Library default');
  }

  const num = Number(scrollSpeed);
  const clamped = Math.max(1, Math.min(100, Number.isFinite(num) ? Math.round(num) : 35));
  const { doc, setDoc } = state.fb.fsMod;
  await setDoc(doc(state.db, 'library_songs', song.id), { scrollSpeed: clamped }, { merge: true });

  const idx = state.librarySongs.findIndex(s => s.id === song.id);
  if (idx >= 0) {
    state.librarySongs[idx] = { ...state.librarySongs[idx], scrollSpeed: clamped };
  }
  if (state.directLibrarySong && state.directLibrarySong.id === song.id) {
    state.directLibrarySong = { ...state.directLibrarySong, scrollSpeed: clamped };
  }
  saveLocalLibrary();
  return true;
}

async function removeSong(songId, source = 'personal') {
  if (!isSignedIn()) return;

  if (source === 'library') {
    if (!isAdmin()) return;
    if (!state.fbReady || !state.user) {
      throw new Error('Cloud connection required to delete from Library');
    }
    const { doc, deleteDoc } = state.fb.fsMod;
    await deleteDoc(doc(state.db, 'library_songs', songId));

    state.librarySongs = state.librarySongs.filter(s => s.id !== songId);
    saveLocalLibrary();
    if (state.songPrefs[songId]) {
      await saveUserSongPrefs(songId, {}, ['transposeOffset', 'capo', 'scrollSpeed', 'favorite']);
    }
    updateAdminToolsUI();
    updateBottomNavUI();
    return;
  }

  state.personalSongs = state.personalSongs.filter(s => s.id !== songId);
  state.dirtyIds.delete(songId);
  state.deletedIds.add(songId);
  saveLocalPersonalSongs();
  savePendingQueues();
  updateBottomNavUI();

  if (state.fbReady && state.user) {
    try {
      const { doc, deleteDoc } = state.fb.fsMod;
      await deleteDoc(doc(state.db, 'users', state.user.uid, 'songs', songId));
      state.deletedIds.delete(songId);
      savePendingQueues();
    } catch (e) {
      console.warn('Queued personal cloud delete:', e);
    }
  }

  if (state.songPrefs[songId]) {
    await saveUserSongPrefs(songId, {}, ['transposeOffset', 'capo', 'scrollSpeed', 'favorite']);
  }
}

async function copyCurrentSongToLibrary() {
  if (state.savingSong) return;
  const song = getActiveSong();
  if (!song || !isAdmin() || state.sharedSong || song.source !== 'personal') return;

  const ok = await showConfirm({
    title: 'Copy to Public Library',
    message: `Create a separate copy of "${song.title}" in the public Library? Your original song in My Songs will remain unchanged.`,
    okText: 'Copy to Library',
    danger: false
  });
  if (!ok) return;

  state.savingSong = true;
  try {
    const libraryCopy = normalizeSong({
      ...song,
      id: generateId(),
      source: 'library',
      isPublic: false,
      favorite: false,
      updatedAt: Date.now()
    }, 'library');

    const saved = await persistSong(libraryCopy, 'library');
    if (!saved) return;
    showToast('Copied to Public Library');
  } catch (err) {
    console.error('Copy to library failed:', err);
    showToast(`Copy failed: ${err?.code || err?.message || 'Permission denied'}`);
  } finally {
    state.savingSong = false;
  }
}

async function saveUserSongPrefs(songId, patch, removeKeys = []) {
  if (!isSignedIn()) {
    promptSignIn('Sign in to save your preferences');
    return false;
  }

  const next = {
    ...(state.songPrefs[songId] || {}),
    ...patch
  };

  for (const key of removeKeys) {
    delete next[key];
  }

  const hasRemainingData =
    next.transposeOffset !== undefined ||
    next.capo !== undefined ||
    next.scrollSpeed !== undefined ||
    Boolean(next.favorite);

  if (hasRemainingData) {
    next.updatedAt = Date.now();
    state.songPrefs[songId] = next;
  } else {
    delete state.songPrefs[songId];
  }

  state.dirtyPrefIds.add(songId);
  saveLocalSongPrefs();
  savePendingQueues();

  if (state.fbReady && state.user) {
    try {
      const { doc, setDoc, deleteDoc } = state.fb.fsMod;
      const ref = doc(state.db, 'users', state.user.uid, 'song_prefs', songId);
      if (hasRemainingData) {
        await setDoc(ref, next);
      } else {
        await deleteDoc(ref);
      }
      state.dirtyPrefIds.delete(songId);
      savePendingQueues();
    } catch (e) {
      console.warn('Queued prefs save:', e);
    }
  }
  return true;
}

async function loadSharedSongFromUrl(params = new URLSearchParams(window.location.search)) {
  const libId = params.get('lib');
  const uid = params.get('u');
  const songId = params.get('s');

  if (libId) {
    let song = getSongById(libId, 'library');
    if (!song) {
      if (!state.fbReady) {
        showToast('Cloud connection required to open this library song');
        return false;
      }
      try {
        const { doc, getDoc } = state.fb.fsMod;
        const snap = await getDoc(doc(state.db, 'library_songs', libId));
        if (!snap.exists()) {
          showToast('Library song not found');
          return false;
        }
        song = normalizeSong({ id: snap.id, ...snap.data(), source: 'library' }, 'library');
        state.directLibrarySong = song;
      } catch (err) {
        console.warn('Library link load error:', err);
        showToast('Unable to open library song');
        return false;
      }
    }

    history.replaceState({ view: 'song', songId: song.id, source: 'library' }, '', window.location.href);
    openSong(song, false, { pushHistory: false });
    return true;
  }

  if (!uid || !songId) return false;
  if (!state.fbReady) {
    showToast('Cloud connection required to open shared songs');
    return false;
  }

  try {
    const { doc, getDoc } = state.fb.fsMod;
    const snap = await getDoc(doc(state.db, 'users', uid, 'songs', songId));
    if (!snap.exists()) {
      showToast('Shared song not found or link disabled');
      return false;
    }
    const song = normalizeSong({ id: snap.id, ...snap.data(), source: 'personal' }, 'personal');
    if (!song.isPublic) {
      showToast('This share link is no longer public');
      return false;
    }
    state.sharedSong = song;
    openSong(song, true, { pushHistory: false });
    return true;
  } catch (err) {
    console.warn('Shared song load error:', err);
    showToast('Unable to open shared song');
    return false;
  }
}

// ============================================================
// 6. VIEW NAVIGATION, BOTTOM TABS & HISTORY
// ============================================================
function isMainTabView(viewName = state.view) {
  return viewName === 'library' || viewName === 'chords' || viewName === 'tuner' || viewName === 'metronome';
}

function updateBottomNavUI() {
  const showNav = isMainTabView(state.view);
  $('bottomNav').classList.toggle('hidden', !showNav);

  const activeNav =
    state.view === 'chords' ? 'chords'
      : state.view === 'tuner' ? 'tuner'
        : state.view === 'metronome' ? 'metronome'
          : (state.activeSource === 'personal' ? 'personal' : 'library');

  const items = [
    ['navLibrary', 'library'],
    ['navPersonal', 'personal'],
    ['navChords', 'chords'],
    ['navTuner', 'tuner'],
    ['navMetronome', 'metronome']
  ];

  for (const [id, key] of items) {
    const el = $(id);
    if (!el) continue;
    const isActive = activeNav === key;
    el.classList.toggle('active', isActive);
    if (isActive) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
}

function updateHeaderActions() {
  const viewName = state.view;
  const onMainTab = isMainTabView(viewName);
  const isShared = viewName === 'song' && Boolean(state.sharedSong);
  const active = viewName === 'song' ? getActiveSong() : null;
  const canPractice = viewName === 'song' && Boolean(active) && (
    state.currentRenderedChords.length >= 2 || hasAnyStrumming(active)
  );
  const editable = viewName === 'song' && canEditSong(active);
  const canCopyToLib = viewName === 'song' && isAdmin() && !isShared && Boolean(active && active.source === 'personal');
  const shareable = viewName === 'song' && !isShared && Boolean(active) && isSignedIn();
  const hasMenuItems = canPractice || editable || shareable || canCopyToLib;

  $('btnBack').classList.toggle('hidden', onMainTab);
  $('brandIcon').classList.toggle('hidden', !onMainTab);
  $('adminBadge').classList.toggle('hidden', !isAdmin() || !onMainTab);
  $('sharedBadge').classList.toggle('hidden', !isShared);
  $('btnSaveSharedCopy').classList.toggle('hidden', !isShared);

  $('songMenuWrap').classList.toggle('hidden', !hasMenuItems);
  $('btnPracticeSong').classList.toggle('hidden', !canPractice);
  $('btnEditSong').classList.toggle('hidden', !editable);
  $('btnShareSong').classList.toggle('hidden', !shareable);
  $('btnCopyToLibrary').classList.toggle('hidden', !canCopyToLib);

  if (!hasMenuItems) closeSongMenu();
}

function setView(viewName, options = {}) {
  const { preserveQuery = false } = options;

  closeSongMenu();

  if (state.view === 'song' && viewName !== 'song') {
    stopAutoScroll({ stopMetro: state.songBpmMetroActive, allowReload: false });
  }
  if (state.view === 'tuner' && viewName !== 'tuner') {
    stopTuner();
  }
  if (state.view === 'chords' && viewName !== 'chords') {
    stopPractice();
  }

  state.view = viewName;

  if (applyPendingReloadIfIdle()) return;

  $('viewLibrary').classList.toggle('hidden', viewName !== 'library');
  $('viewSong').classList.toggle('hidden', viewName !== 'song');
  $('viewEditor').classList.toggle('hidden', viewName !== 'editor');
  $('viewChords').classList.toggle('hidden', viewName !== 'chords');
  $('viewTuner').classList.toggle('hidden', viewName !== 'tuner');
  $('viewMetronome').classList.toggle('hidden', viewName !== 'metronome');

  setWakeLockHolder('songView', viewName === 'song' && Boolean(state.prefs.keepAwake));
  updateHeaderActions();
  updateBottomNavUI();

  if (viewName === 'library') {
    state.directLibrarySong = null;
    $('headerTitle').textContent = 'Delights Chords';
    if (!preserveQuery) clearUrlQueryIfPresent();
    renderLibrary();
  } else if (viewName === 'chords') {
    $('headerTitle').textContent = 'Delights Chords';
    if (!preserveQuery) clearUrlQueryIfPresent();
    syncChordsModeUI();
  } else if (viewName === 'tuner' || viewName === 'metronome') {
    $('headerTitle').textContent = 'Delights Chords';
    if (!preserveQuery) clearUrlQueryIfPresent();
  } else if (viewName === 'editor') {
    if (!state.editingSongId) {
      $('headerTitle').textContent = 'New Song';
    } else if (state.editingOriginSource === 'library') {
      $('headerTitle').textContent = 'Edit Library Song';
    } else {
      $('headerTitle').textContent = 'Edit Song';
    }
  }
  window.scrollTo(0, 0);
}

function navigateToMainTab(tabKey) {
  if (tabKey === 'chords' || tabKey === 'tuner' || tabKey === 'metronome') {
    history.replaceState({ view: tabKey }, '', window.location.pathname);
    setView(tabKey);
    return;
  }

  state.activeSource = tabKey === 'personal' ? 'personal' : 'library';
  state.selectedTag = '';
  state.selectedKey = '';
  history.replaceState({ view: 'library', source: state.activeSource }, '', window.location.pathname);
  setView('library');
}

function pushViewHistory(view, extra = {}) {
  try {
    history.pushState({ view, ...extra }, '');
    state.historyDepth++;
  } catch {}
}

async function goBack() {
  closeSongMenu();

  if (state.view === 'editor' && isEditorDirty()) {
    const ok = await showConfirm({
      title: 'Discard Changes?',
      message: 'You have unsaved edits in this song. Leave without saving?',
      okText: 'Discard',
      danger: true,
      skipHistoryOnOk: true
    });
    if (!ok) return;
    state.editorSnapshot = '';

    if (state.historyDepth > 0) {
      history.go(-2);
      return;
    }

    state.ignoreNextPop = true;
    history.back();
    if (state.editingSongId) {
      const existing = getSongById(state.editingSongId, state.editingOriginSource);
      if (existing) {
        openSong(existing, false, { pushHistory: false });
        return;
      }
    }
    setView('library');
    return;
  }

  if (state.sharedSong && state.view === 'song') {
    state.sharedSong = null;
    clearUrlQueryIfPresent();
    setView('library');
    return;
  }

  if (state.historyDepth > 0) {
    history.back();
    return;
  }

  if (state.view === 'editor' && state.editingSongId) {
    const existing = getSongById(state.editingSongId, state.editingOriginSource);
    if (existing) {
      openSong(existing, false, { pushHistory: false });
      return;
    }
  }
  setView('library');
}

function getSongById(id, source = null) {
  if (!id) return null;
  if (source === 'library') {
    return state.librarySongs.find(s => s.id === id) ||
      (state.directLibrarySong && state.directLibrarySong.id === id ? state.directLibrarySong : null);
  }
  if (source === 'personal') return state.personalSongs.find(s => s.id === id) || null;
  return state.librarySongs.find(s => s.id === id) ||
    state.personalSongs.find(s => s.id === id) ||
    (state.directLibrarySong && state.directLibrarySong.id === id ? state.directLibrarySong : null);
}

function getCurrentSourceList() {
  if (state.activeSource === 'personal') {
    return isSignedIn() ? state.personalSongs : [];
  }
  return state.librarySongs;
}

// ============================================================
// 7. LIBRARY & MY SONGS RENDERING
// ============================================================
function renderKeyFilter() {
  const select = $('keyFilterSelect');
  if (!select) return;

  const sourceList = getCurrentSourceList();
  const keySet = new Set();
  for (const song of sourceList) {
    const eff = getEffectiveSongPrefs(song);
    const effKey = transposeKey(song.key, eff.transposeOffset);
    if (effKey) keySet.add(effKey);
  }

  const keys = Array.from(keySet).sort((a, b) => {
    const ia = KEY_SORT_ORDER.indexOf(a);
    const ib = KEY_SORT_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });

  if (state.selectedKey && !keySet.has(state.selectedKey)) {
    state.selectedKey = '';
  }

  select.innerHTML = [
    '<option value="">All Keys</option>',
    ...keys.map(k => `<option value="${escapeHtml(k)}">Key ${escapeHtml(k)}</option>`)
  ].join('');
  select.value = state.selectedKey;
  select.disabled = keys.length === 0;
}

function getFilteredSongs() {
  const sourceList = getCurrentSourceList();
  const q = state.search.trim().toLowerCase();

  let list = sourceList.filter(song => {
    const eff = getEffectiveSongPrefs(song);
    if (state.onlyFav && !eff.favorite) return false;
    if (state.selectedKey && transposeKey(song.key, eff.transposeOffset) !== state.selectedKey) return false;
    if (state.selectedTag && !song.tags.includes(state.selectedTag)) return false;
    if (!q) return true;
    return getSongSearchHaystack(song).includes(q);
  });

  if (state.sortBy === 'title') {
    list.sort((a, b) => a.title.localeCompare(b.title));
  } else if (state.sortBy === 'artist') {
    list.sort((a, b) => (a.artist || 'zzz').localeCompare(b.artist || 'zzz') || a.title.localeCompare(b.title));
  } else {
    list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  return list;
}

function renderTagFilters() {
  const sourceList = getCurrentSourceList();
  const tagSet = new Set();
  for (const s of sourceList) {
    for (const t of s.tags) tagSet.add(t);
  }
  const tags = Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  const row = $('tagFilterRow');

  if (!tags.length) {
    state.selectedTag = '';
    row.classList.add('hidden');
    row.innerHTML = '';
    return;
  }

  if (state.selectedTag && !tagSet.has(state.selectedTag)) {
    state.selectedTag = '';
  }

  row.classList.remove('hidden');
  row.innerHTML = [
    `<button type="button" class="chip-btn${!state.selectedTag ? ' active' : ''}" data-tag="">All</button>`,
    ...tags.map(t => `<button type="button" class="chip-btn${state.selectedTag === t ? ' active' : ''}" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</button>`)
  ].join('');
}

function renderLibrary() {
  updateBottomNavUI();
  renderKeyFilter();
  renderTagFilters();

  const signedIn = isSignedIn();
  const isPersonalTab = state.activeSource === 'personal';

  $('mySongsActionBar').classList.toggle('hidden', !isPersonalTab);
  if (isPersonalTab) {
    $('mySongsBarHint').textContent = signedIn
      ? 'Private to your account & cloud synced'
      : 'Tap + Song to sign in and build your personal songbook';
  }

  const sourceList = getCurrentSourceList();
  const filtered = getFilteredSongs();
  const listEl = $('songList');
  const emptyEl = $('emptyLibrary');
  const countEl = $('songCount');

  if (!sourceList.length) {
    listEl.innerHTML = '';
    countEl.textContent = '';
    emptyEl.classList.remove('hidden');

    if (isPersonalTab) {
      $('emptyTitle').textContent = 'Your personal songbook is empty';
      $('emptyDesc').textContent = signedIn
        ? 'Songs added here are private to your account only.'
        : 'Create and save your own private chord sheets & tabs. Tap + Song to sign in.';
      $('btnEmptyAdd').classList.remove('hidden');
    } else {
      $('emptyTitle').textContent = 'Library is empty';
      $('emptyDesc').textContent = isAdmin()
        ? 'Add songs in My Songs first, then open any song and use the ⋮ menu to Copy to Library.'
        : 'Songs published to the Delights Chords library will appear here.';
      $('btnEmptyAdd').classList.add('hidden');
    }
    return;
  }

  emptyEl.classList.add('hidden');
  const label = isPersonalTab ? 'personal song' : 'library song';
  countEl.textContent = `${filtered.length} of ${sourceList.length} ${label}${sourceList.length === 1 ? '' : 's'}`;

  if (!filtered.length) {
    listEl.innerHTML = '<div class="empty-state"><p>No matching songs found.</p></div>';
    return;
  }

  listEl.innerHTML = filtered.map(song => {
    const eff = getEffectiveSongPrefs(song);
    const effKey = transposeKey(song.key, eff.transposeOffset);
    const chips = [];
    if (effKey) chips.push(`<span class="meta-chip accent">Key ${escapeHtml(effKey)}</span>`);
    if (eff.capo > 0) chips.push(`<span class="meta-chip">Capo ${eff.capo}</span>`);
    if (song.bpm) chips.push(`<span class="meta-chip">${song.bpm} BPM</span>`);
    if (song.timeSig && song.timeSig !== '4/4') chips.push(`<span class="meta-chip">${escapeHtml(song.timeSig)}</span>`);
    if (song.source === 'personal' && song.isPublic) chips.push('<span class="meta-chip shared">Shared</span>');
    for (const t of song.tags.slice(0, 3)) {
      chips.push(`<span class="meta-chip">${escapeHtml(t)}</span>`);
    }

    const favHtml = `<button type="button" class="song-card-fav${eff.favorite ? ' is-fav' : ''}" data-fav-id="${escapeHtml(song.id)}" data-fav-source="${song.source}" aria-label="${eff.favorite ? 'Remove favorite' : 'Add favorite'}">${eff.favorite ? '★' : '☆'}</button>`;

    return `
      <div class="song-card" role="button" tabindex="0" data-song-id="${escapeHtml(song.id)}" data-song-source="${song.source}">
        <div class="song-card-main">
          <div class="song-card-title">${escapeHtml(song.title)}</div>
          <div class="song-card-artist">${escapeHtml(song.artist || 'Unknown Artist')}</div>
          <div class="song-card-meta">${chips.join('')}</div>
        </div>
        ${favHtml}
      </div>
    `;
  }).join('');
}

// ============================================================
// 7B. CHORDS TAB (BROWSE LIBRARY & PRACTICE MODE)
// ============================================================
function syncChordsModeUI() {
  const isPractice = state.chordsMode === 'practice';
  if (!isPractice) stopPractice();

  $('chordsModeTabs')?.querySelectorAll('[data-chords-mode]').forEach(btn => {
    const active = btn.dataset.chordsMode === state.chordsMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  $('chordsBrowsePanel')?.classList.toggle('hidden', isPractice);
  $('chordsPracticePanel')?.classList.toggle('hidden', !isPractice);

  const sub = $('chordsViewSub');
  if (sub) {
    sub.textContent = isPractice
      ? 'Build clean chord transitions & steady strumming grooves'
      : 'Tap any chord diagram to view all voicings & fingerings';
  }

  if (isPractice) {
    refreshPracticeView();
  } else {
    renderChordsLibrary();
  }
}

function renderChordRootButtons() {
  const row = $('chordRootRow');
  if (!row) return;
  row.innerHTML = CHORD_ROOTS.map(r => `
    <button type="button" class="chord-root-btn${state.chordLibRoot === r ? ' active' : ''}" data-chord-root="${escapeHtml(r)}">${escapeHtml(r)}</button>
  `).join('');
}

function renderChordsLibrary() {
  const grid = $('chordLibGrid');
  const emptyEl = $('chordLibEmpty');
  const countEl = $('chordLibCount');
  if (!grid) return;

  const isSearching = Boolean(state.chordLibSearch.trim());
  const inKeyMode = !isSearching && state.chordLibCat === 'inKey';

  $('chordRootRow')?.querySelectorAll('[data-chord-root]').forEach(btn => {
    btn.classList.toggle('active', !isSearching && btn.dataset.chordRoot === state.chordLibRoot);
  });

  $('chordCatRow')?.querySelectorAll('[data-chord-cat]').forEach(btn => {
    btn.classList.toggle('active', !isSearching && btn.dataset.chordCat === state.chordLibCat);
  });

  // Resolve C# Major -> Db Major and Ab Minor -> G# Minor in In-Key mode for clean diatonic spelling
  let displayKeyRoot = state.chordLibRoot;
  if (state.chordLibRoot === 'C#' && state.chordLibKeyQual === 'major') {
    displayKeyRoot = 'Db';
  } else if (state.chordLibRoot === 'Ab' && state.chordLibKeyQual === 'minor') {
    displayKeyRoot = 'G#';
  }

  $('chordInKeyBar')?.classList.toggle('hidden', !inKeyMode);
  if (inKeyMode) {
    const qualLabel = state.chordLibKeyQual === 'minor' ? 'Minor' : 'Major';
    $('chordInKeyLabel').textContent = `Chords in Key of ${displayKeyRoot} ${qualLabel}`;
    $('btnKeyMaj')?.classList.toggle('active', state.chordLibKeyQual === 'major');
    $('btnKeyMin')?.classList.toggle('active', state.chordLibKeyQual === 'minor');
  }

  const keySymbol = displayKeyRoot + (state.chordLibKeyQual === 'minor' ? 'm' : '');
  const keyChords = inKeyMode ? getChordsWithDegreesForKey(keySymbol, { includeDiminished: true }) : null;

  const list = getChordsLibraryList({
    root: state.chordLibRoot,
    category: state.chordLibCat,
    search: state.chordLibSearch,
    keyChords
  });

  if (!list.length) {
    grid.innerHTML = '';
    countEl.textContent = '';
    emptyEl?.classList.remove('hidden');
    return;
  }

  emptyEl?.classList.add('hidden');

  if (isSearching) {
    countEl.textContent = `${list.length} matching chord${list.length === 1 ? '' : 's'}`;
  } else if (inKeyMode) {
    const qualLabel = state.chordLibKeyQual === 'minor' ? 'Minor' : 'Major';
    countEl.textContent = `${list.length} chords in Key of ${displayKeyRoot} ${qualLabel}`;
  } else {
    const catLabels = { common: 'Common', extended: 'Extended', slash: 'Slash', all: 'All' };
    countEl.textContent = `${list.length} chord${list.length === 1 ? '' : 's'} in ${state.chordLibRoot} • ${catLabels[state.chordLibCat] || 'All'}`;
  }

  const leftHanded = Boolean(state.prefs.leftHanded);
  grid.innerHTML = list.map(item => {
    const svg = item.positions.length
      ? renderChordSvg(item.positions[0], { compact: true, leftHanded, width: 92, height: 100 })
      : renderUnknownChordSvg(item.name, { compact: true, width: 92, height: 100 });
    const shapeLabel = item.voicingCount === 1 ? '1 shape' : `${item.voicingCount} shapes`;
    const degreeHtml = item.degree
      ? `<span class="chord-lib-degree" title="Scale degree ${escapeHtml(item.degree)}">${escapeHtml(item.degree)}</span>`
      : '';
    return `
      <div class="chord-lib-card" role="button" tabindex="0" data-chord="${escapeHtml(item.name)}">
        <div class="chord-lib-card-head">
          <span class="chord-lib-title-group">
            <span class="chord-lib-name">${escapeHtml(item.name)}</span>
            ${degreeHtml}
          </span>
          <span class="chord-lib-shapes">${shapeLabel}</span>
        </div>
        ${svg}
      </div>
    `;
  }).join('');
}

// ============================================================
// 8. SONG PERFORMANCE VIEW
// ============================================================
function syncSongBpmChipUI() {
  const bpmBtn = $('songMetaRow')?.querySelector('[data-open-bpm]');
  if (!bpmBtn) return;
  const active = Boolean(isMetronomeRunning() && state.songBpmMetroActive);
  bpmBtn.classList.toggle('bpm-active', active);
  bpmBtn.setAttribute('aria-pressed', String(active));
}

function syncSongFavButtonUI(song) {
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

function renderStrummingStrip(song) {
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

function openSong(song, isShared = false, options = {}) {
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
    pushViewHistory('song', { songId: song.id, source: song.source });
  }
  setView('song');
  renderSongView(song, true);
}

function getActiveSong() {
  return state.sharedSong || getSongById(state.currentSongId, state.currentSongSource);
}

function getAudioPitchOffset() {
  const song = getActiveSong();
  const capoShift = Math.max(0, Number(state.viewCapo) || 0);
  const tuningShift = song ? getTuningPitchOffset(song.tuning) : 0;
  return capoShift + tuningShift;
}

function renderSongView(song, syncControls = true) {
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
  updateHeaderActions();

  if (isAudioScrollRunning()) {
    refreshAudioScrollTargets($('songBody'), getAudioPitchOffset());
  }
}

function updateSaveViewPrefsButton(song) {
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

function renderChordsUsedStrip(chords) {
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
// 9. CHORD DIAGRAM MODAL
// ============================================================
function openChordModal(chordName) {
  const info = getChordPositions(chordName);
  state.modalChordName = chordName;
  state.modalPositions = info.positions;
  state.modalVoicingIndex = 0;

  $('chordModalTitle').textContent = info.simplified ? `${chordName} (basic)` : chordName;
  renderChordModalVoicing();
  openModal('modalChord');
}

function renderChordModalVoicing() {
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
// 10. SHARED WAKE LOCK & HYBRID AUTO-SCROLL
// ============================================================
async function syncWakeLock() {
  if (!('wakeLock' in navigator)) return;

  if (state.wakeLockHolders.size > 0) {
    if (state.wakeLock) return;
    try {
      state.wakeLock = await navigator.wakeLock.request('screen');
      state.wakeLock.addEventListener('release', () => {
        state.wakeLock = null;
      });
    } catch {}
  } else if (state.wakeLock) {
    try {
      await state.wakeLock.release();
    } catch {}
    state.wakeLock = null;
  }
}

function setWakeLockHolder(holderKey, active) {
  if (active) state.wakeLockHolders.add(holderKey);
  else state.wakeLockHolders.delete(holderKey);
  syncWakeLock();
}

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

function startScrollLoop() {
  state.scrolling = true;
  state.scrollLastTs = performance.now();
  state.scrollCarry = 0;
  state.scrollYieldUntil = 0;
  updateScrollButton();
  setWakeLockHolder('scroll', true);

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

async function toggleAutoScroll() {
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
      onWakeLockChange: active => setWakeLockHolder('audioScroll', active)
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

function stopAutoScroll({ stopMetro = false, allowReload = true } = {}) {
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
  setWakeLockHolder('scroll', false);
  setWakeLockHolder('audioScroll', false);

  if (stopMetro && isMetronomeRunning()) {
    stopMetronome();
  }

  if (allowReload) {
    applyPendingReloadIfIdle();
  }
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

// ============================================================
// 11. SONG EDITOR, PERMANENT TRANSPOSE, STRUMMING, TAP CHORDS & TAB BUILDER
// ============================================================
function getEditorFormSnapshot() {
  return JSON.stringify([
    $('edTitle').value,
    $('edArtist').value,
    $('edKey').value,
    $('edCapo').value,
    $('edBpm').value,
    $('edTimeSig').value,
    $('edTuning').value,
    $('edStrumGrid').value,
    $('edStrumming').value,
    $('edStrummingHalf').value,
    $('edTags').value,
    $('edNotes').value,
    $('edContent').value
  ]);
}

function isEditorDirty() {
  return state.view === 'editor' && Boolean(state.editorSnapshot) && getEditorFormSnapshot() !== state.editorSnapshot;
}

function syncEditorCursorTracking() {
  const ed = $('edContent');
  if (!ed) return;
  state.edSelStart = ed.selectionStart ?? ed.value.length;
  state.edSelEnd = ed.selectionEnd ?? state.edSelStart;
}

function updateTapHistoryUI() {
  if ($('btnTapUndo')) $('btnTapUndo').disabled = state.tapUndoStack.length === 0;
  if ($('btnTapRedo')) $('btnTapRedo').disabled = state.tapRedoStack.length === 0;
}

function clearTapHistory() {
  if (!state.tapUndoStack.length && !state.tapRedoStack.length) return;
  state.tapUndoStack = [];
  state.tapRedoStack = [];
  updateTapHistoryUI();
}

function renderEditorStrumPreview() {
  const box = $('edStrumPreview');
  if (!box) return;
  const main = $('edStrumming').value.trim();
  const half = $('edStrummingHalf').value.trim();
  const grid = $('edStrumGrid').value || 'auto';
  const timeSig = $('edTimeSig')?.value || '4/4';

  box.innerHTML = renderInteractiveStrumEditorHtml(main, half, grid, timeSig);
}

function setEditorMode(mode) {
  state.editorMode = mode;
  $('edContent').classList.toggle('hidden', mode !== 'text');
  $('edTapEditor').classList.toggle('hidden', mode !== 'tap');
  $('edPreview').classList.toggle('hidden', mode !== 'preview');

  $('btnToggleTapMode').classList.toggle('active', mode === 'tap');
  $('btnToggleTapMode').textContent = mode === 'tap' ? 'Text Edit' : 'Tap Chords';
  $('btnTogglePreview').classList.toggle('active', mode === 'preview');
  $('btnTogglePreview').textContent = mode === 'preview' ? 'Edit' : 'Preview';

  if (mode === 'tap') {
    renderTapEditor();
  } else if (mode === 'preview') {
    const { html } = renderSongHtml($('edContent').value, 0, shouldUseFlats($('edKey').value, 0));
    $('edPreview').innerHTML = html || '<div class="comment-line">Nothing to preview yet.</div>';
  }
  renderQuickChordChips();
}

function transposeEditorSheet(semitones) {
  if (!semitones) return;
  const curKey = $('edKey').value || 'G';
  const nextKey = normalizeEditorKey(transposeKey(curKey, semitones));
  const useFlats = shouldUseFlats(curKey, semitones);

  $('edKey').value = nextKey;
  $('edContent').value = transposeSongContent($('edContent').value, semitones, useFlats);
  syncEditorCursorTracking();
  clearTapHistory();

  const tapParsed = parseChordToken(state.tapActiveChord);
  if (tapParsed.playable && tapParsed.base) {
    state.tapActiveChord = `${transposeChord(tapParsed.base, semitones, useFlats)}${tapParsed.suffixChar}`;
  } else if (tapParsed.art !== 'nc') {
    const keyChords = getChordsForKey(nextKey);
    state.tapActiveChord = keyChords[0] || nextKey;
  }
  $('tapActiveChordDisplay').textContent = state.tapActiveChord;

  renderQuickChordChips();
  if (state.editorMode === 'tap') {
    renderTapEditor();
  } else if (state.editorMode === 'preview') {
    const { html } = renderSongHtml($('edContent').value, 0, shouldUseFlats(nextKey, 0));
    $('edPreview').innerHTML = html || '<div class="comment-line">Nothing to preview yet.</div>';
  }

  showToast(`Sheet transposed to Key ${nextKey}`);
}

function openEditor(song = null, options = {}) {
  if (!isSignedIn()) {
    promptSignIn('Sign in to add or edit songs');
    return;
  }
  if (song && !canEditSong(song)) {
    showToast('Only Admin can edit Library songs');
    return;
  }

  const { pushHistory = true } = options;
  state.editingSongId = song ? song.id : null;
  state.editingOriginSource = song ? song.source : null;
  state.lastEditorUsedChordsSig = '';
  state.tapUndoStack = [];
  state.tapRedoStack = [];
  updateTapHistoryUI();

  initTabBuilderGrid(16);

  $('edTitle').value = song ? song.title : '';
  $('edArtist').value = song ? song.artist : '';
  $('edKey').value = normalizeEditorKey(song ? song.key : 'G');
  $('edCapo').value = song ? song.capo : 0;
  $('edBpm').value = song && song.bpm ? song.bpm : '';
  $('edTimeSig').value = song && VALID_TIME_SIGS.has(song.timeSig) ? song.timeSig : '4/4';
  setEditorTuningValue(song ? song.tuning : 'Standard');
  const initialGrid = song && VALID_STRUM_GRIDS.has(song.strumGrid) ? song.strumGrid : 'auto';
  $('edStrumGrid').value = initialGrid;
  state.edLastStrumGrid = initialGrid;
  $('edStrumming').value = song ? song.strumming : '';
  $('edStrummingHalf').value = song ? song.strummingHalf : '';
  $('edTags').value = song ? song.tags.join(', ') : '';
  $('edNotes').value = song ? song.notes : '';
  $('edContent').value = song ? song.content : '';
  state.edSelStart = $('edContent').value.length;
  state.edSelEnd = state.edSelStart;
  renderEditorStrumPreview();

  const keyChords = getChordsForKey($('edKey').value || 'G');
  state.tapActiveChord = keyChords[0] || 'G';
  state.tapGranularity = 'word';
  $('btnTapGranularity').textContent = 'Word';
  $('btnTapGranularity').classList.remove('active');
  $('tapActiveChordDisplay').textContent = state.tapActiveChord;

  $('btnDeleteSong').classList.toggle('hidden', !song);
  setEditorMode('text');

  state.editorSnapshot = getEditorFormSnapshot();

  if (pushHistory) {
    pushViewHistory('editor', { editingSongId: state.editingSongId, source: state.editingOriginSource });
  }
  setView('editor');
}

function extractUsedChordsFromEditor() {
  const text = $('edContent').value || '';
  const used = [];
  const re = /\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const parsed = parseChordToken(m[1]);
    if (parsed.playable && parsed.base) used.push(parsed.base);
  }
  return used;
}

function renderQuickChordChips() {
  const key = $('edKey').value || 'G';
  const baseChords = getChordsForKey(key);
  const usedChords = extractUsedChordsFromEditor();
  const chordSet = new Set(baseChords);
  for (const c of usedChords) chordSet.add(c);

  const activeTapParsed = parseChordToken(state.tapActiveChord);
  if (state.editorMode === 'tap' && activeTapParsed.playable && activeTapParsed.base) {
    chordSet.add(activeTapParsed.base);
  }

  const chords = Array.from(chordSet);
  state.lastEditorUsedChordsSig = chords.join(',');

  const sections = ['{Intro}', '{Verse}', '{Chorus}', '{Bridge}', '{Solo}'];
  const inTap = state.editorMode === 'tap';

  const chordButtons = chords.map(c => {
    const sel = inTap && activeTapParsed.base === c ? ' selected' : '';
    return `<button type="button" class="quick-chip${sel}" data-chord-chip="${escapeHtml(c)}">${escapeHtml(c)}</button>`;
  });

  const strumSel = inTap && activeTapParsed.art === 'strum' ? ' selected' : '';
  const muteSel = inTap && activeTapParsed.art === 'mute' ? ' selected' : '';
  const ncSel = inTap && activeTapParsed.art === 'nc' ? ' selected' : '';

  const artButtons = [
    `<button type="button" class="quick-chip chip-meta${strumSel}" data-art-suffix="*" title="Single strum (let ring) — e.g. [G*]">* ↓</button>`,
    `<button type="button" class="quick-chip chip-art${muteSel}" data-art-suffix="x" title="Strum & mute (stop) — e.g. [Gx]">x ↓✕</button>`,
    `<button type="button" class="quick-chip chip-meta${ncSel}" data-nc-chip="1" title="No Chord / Stop">N.C.</button>`
  ];

  const barButtons = inTap
    ? []
    : [
        '<button type="button" class="quick-chip chip-meta" data-insert="|" data-smart-bar="1" title="Insert bar divider without extra spaces">| Bar</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="/" title="Insert beat hold slash inside a bar (e.g. |[G]/[Em][D]|)">/ Beat</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="|::|" data-caret-back="2" title="Insert universal repeat barlines (repeats 2x automatically)">|: :|</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="||" title="Insert double barline (end of section)">||</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="{c: }" data-caret-back="1" title="Insert performance note / comment ({c: ...})">Note</button>'
      ];

  const metaButtons = inTap
    ? []
    : sections.map(x => `<button type="button" class="quick-chip chip-meta" data-insert="${escapeHtml(x)}\n">${escapeHtml(x.replace(/[{}]/g, ''))}</button>`);

  $('quickChordChips').innerHTML = [...chordButtons, ...artButtons, ...barButtons, ...metaButtons].join('');
}

// Insert at last cursor position without popping up mobile keyboard or jumping the sticky preset bar
function insertAtCursor(textarea, text, caretBack = 0, options = {}) {
  const { smartBar = false } = options;
  const wasFocused = document.activeElement === textarea;
  const prevScrollY = window.scrollY;
  const prevTaScrollTop = textarea.scrollTop;

  const rawStart = wasFocused
    ? (textarea.selectionStart ?? textarea.value.length)
    : (Number.isFinite(state.edSelStart) ? state.edSelStart : (textarea.selectionStart ?? textarea.value.length));
  const rawEnd = wasFocused
    ? (textarea.selectionEnd ?? rawStart)
    : (Number.isFinite(state.edSelEnd) ? state.edSelEnd : (textarea.selectionEnd ?? rawStart));

  const start = Math.max(0, Math.min(textarea.value.length, rawStart));
  const end = Math.max(start, Math.min(textarea.value.length, rawEnd));

  let before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  let insertText = text;

  // Prevent accidental duplicate "| |" when tapping | Bar directly after a single barline
  if (smartBar && insertText === '|') {
    if (/(?:^|[^|])\|\s*$/.test(before)) {
      before = before.replace(/\|\s*$/, '|');
      insertText = '';
    } else {
      before = before.replace(/[ \t]+$/, '');
    }
  }

  textarea.value = before + insertText + after;
  const nextPos = Math.max(before.length, before.length + insertText.length - caretBack);
  state.edSelStart = nextPos;
  state.edSelEnd = nextPos;

  if (wasFocused) {
    textarea.setSelectionRange(nextPos, nextPos);
    textarea.scrollTop = prevTaScrollTop;
    if (Math.abs(window.scrollY - prevScrollY) > 2) {
      window.scrollTo(0, prevScrollY);
    }
  } else {
    try {
      textarea.selectionStart = nextPos;
      textarea.selectionEnd = nextPos;
    } catch {}
  }
}

function applyArticulationAtCursor(textarea, suffix) {
  const wasFocused = document.activeElement === textarea;
  const prevScrollY = window.scrollY;
  const prevTaScrollTop = textarea.scrollTop;

  const rawStart = wasFocused
    ? (textarea.selectionStart ?? textarea.value.length)
    : (Number.isFinite(state.edSelStart) ? state.edSelStart : (textarea.selectionStart ?? textarea.value.length));
  const rawEnd = wasFocused
    ? (textarea.selectionEnd ?? rawStart)
    : (Number.isFinite(state.edSelEnd) ? state.edSelEnd : (textarea.selectionEnd ?? rawStart));

  const start = Math.max(0, Math.min(textarea.value.length, rawStart));
  const end = Math.max(start, Math.min(textarea.value.length, rawEnd));
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);

  const commit = (nextVal, nextPos) => {
    textarea.value = nextVal;
    state.edSelStart = nextPos;
    state.edSelEnd = nextPos;
    if (wasFocused) {
      textarea.setSelectionRange(nextPos, nextPos);
      textarea.scrollTop = prevTaScrollTop;
      if (Math.abs(window.scrollY - prevScrollY) > 2) {
        window.scrollTo(0, prevScrollY);
      }
    } else {
      try {
        textarea.selectionStart = nextPos;
        textarea.selectionEnd = nextPos;
      } catch {}
    }
  };

  const m = before.match(/\[([^\[\]]+)\]$/);
  if (m) {
    const parsed = parseChordToken(m[1]);
    if (parsed.playable && parsed.base) {
      const targetArt = suffix === '*' ? 'strum' : 'mute';
      const nextToken = parsed.art === targetArt ? parsed.base : `${parsed.base}${suffix}`;
      const nextBefore = before.slice(0, m.index) + `[${nextToken}]`;
      commit(nextBefore + after, nextBefore.length);
      return;
    }
  }

  if (after.startsWith(']')) {
    const openIdx = before.lastIndexOf('[');
    const closeIdx = before.lastIndexOf(']');
    if (openIdx > closeIdx) {
      const inside = before.slice(openIdx + 1);
      const parsed = parseChordToken(inside);
      if (parsed.playable && parsed.base) {
        const targetArt = suffix === '*' ? 'strum' : 'mute';
        const nextToken = parsed.art === targetArt ? parsed.base : `${parsed.base}${suffix}`;
        const nextBefore = before.slice(0, openIdx + 1) + nextToken;
        commit(nextBefore + after, nextBefore.length + 1);
        return;
      }
    }
  }

  showToast(`Tap a chord first, then tap ${suffix === '*' ? '* ↓' : 'x ↓✕'} to mark it`);
}

// --- Tap-to-Place Chord Mode (Word + Syllable, Directives, Inline Bars, Scroll-Safe & Undo/Redo) ---
function tokenizeLyricLineForTap(line, granularity = 'word') {
  const tokens = [];
  const re = /\[([^\]]+)\]|(:\|:|\|:|:\||\|\||\|)|(\s+|(?:[^\s\[\]|:]+|:(?!\|))+)/g;
  let pendingChord = '';
  let m;

  while ((m = re.exec(line)) !== null) {
    if (m[1] !== undefined) {
      if (pendingChord) {
        tokens.push({ chord: pendingChord, text: '' });
      }
      pendingChord = m[1].trim();
    } else if (m[2] !== undefined) {
      if (pendingChord) {
        tokens.push({ chord: pendingChord, text: '' });
        pendingChord = '';
      }
      tokens.push({ chord: '', text: m[2], isBar: true });
    } else if (m[3] !== undefined) {
      const part = m[3];
      if (/^\s+$/.test(part)) {
        if (pendingChord) {
          tokens.push({ chord: pendingChord, text: '' });
          pendingChord = '';
        }
        tokens.push({ chord: '', text: part, isSpace: true });
      } else if (granularity === 'syllable') {
        const units = splitGraphemes(part);
        units.forEach((u, idx) => {
          tokens.push({ chord: idx === 0 ? pendingChord : '', text: u });
        });
        pendingChord = '';
      } else {
        tokens.push({ chord: pendingChord, text: part });
        pendingChord = '';
      }
    }
  }

  if (pendingChord) {
    tokens.push({ chord: pendingChord, text: '' });
  }
  return tokens;
}

function rebuildLineFromTapTokens(tokens) {
  return tokens
    .filter(t => t.chord || t.text)
    .map(t => (t.chord ? `[${t.chord}]` : '') + t.text)
    .join('');
}

function buildTapLineInnerHtml(line, lineIdx) {
  const isSyl = state.tapGranularity === 'syllable';
  const tokens = tokenizeLyricLineForTap(line, state.tapGranularity);
  const pieces = tokens.map((tok, tokIdx) => {
    if (tok.isSpace) return '<span class="tap-space" aria-hidden="true"></span>';
    if (tok.isBar) return `<span class="tap-bar-sep" title="${escapeHtml(tok.text)}" aria-hidden="true"></span>`;
    const pill = tok.chord
      ? `<button type="button" class="tap-chord-pill" data-tap-remove="${lineIdx}:${tokIdx}" title="Tap to remove chord">${escapeHtml(tok.chord)} ✕</button>`
      : '';
    const word = tok.text
      ? `<button type="button" class="tap-word${isSyl ? ' is-syl' : ''}" data-tap-place="${lineIdx}:${tokIdx}">${escapeHtml(tok.text)}</button>`
      : '';
    return `<span class="tap-token">${pill}${word}</span>`;
  }).join('');

  return `${pieces}<button type="button" class="tap-end-slot" data-tap-append="${lineIdx}" title="Add chord at end of line">+ ${escapeHtml(state.tapActiveChord)}</button>`;
}

function syncTapActiveChordUI() {
  $('tapActiveChordDisplay').textContent = state.tapActiveChord;
  const label = `+ ${state.tapActiveChord}`;
  $('tapEditorLines')?.querySelectorAll('.tap-end-slot').forEach(btn => {
    btn.textContent = label;
  });
  renderQuickChordChips();
}

function syncQuickChordChipsIfChanged() {
  const key = $('edKey').value || 'G';
  const nextSet = new Set(getChordsForKey(key));
  for (const c of extractUsedChordsFromEditor()) nextSet.add(c);
  const activeParsed = parseChordToken(state.tapActiveChord);
  if (activeParsed.playable && activeParsed.base) nextSet.add(activeParsed.base);
  const nextSig = Array.from(nextSet).join(',');
  if (nextSig !== state.lastEditorUsedChordsSig) {
    renderQuickChordChips();
  }
}

function renderTapEditor() {
  const raw = $('edContent').value;
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const container = $('tapEditorLines');
  const isSyl = state.tapGranularity === 'syllable';

  $('tapActiveChordDisplay').textContent = state.tapActiveChord;
  $('btnTapGranularity').textContent = isSyl ? 'Syllable' : 'Word';
  $('btnTapGranularity').classList.toggle('active', isSyl);
  updateTapHistoryUI();

  if (!raw.trim()) {
    container.innerHTML = '<div class="comment-line">Type or paste your lyrics in Text Edit first, then switch to Tap Chords to place chords with one tap.</div>';
    return;
  }

  let inTab = false;
  const html = [];

  lines.forEach((line, lineIdx) => {
    const trimmed = line.trim();
    const directive = classifyDirective(trimmed);

    if (inTab) {
      html.push(`<div class="tap-line-tab">${escapeHtml(line)}</div>`);
      if (directive?.type === 'tab_end') inTab = false;
      return;
    }

    if (directive?.type === 'tab_start') {
      inTab = true;
      html.push('<div class="tap-line-section">Guitar Tab</div>');
      return;
    }

    if (isTabLine(line) || isBarProgressionLine(line)) {
      html.push(`<div class="tap-line-tab">${escapeHtml(line)}</div>`);
      return;
    }

    if (!trimmed) {
      html.push('<div class="empty-line"></div>');
      return;
    }

    if (directive) {
      if (directive.type === 'comment') {
        html.push(`<div class="tap-line-comment">${escapeHtml(directive.label)}</div>`);
      } else if (directive.type === 'section') {
        html.push(`<div class="tap-line-section">${escapeHtml(directive.label)}</div>`);
      } else {
        html.push(`<div class="tap-line-directive">${escapeHtml(trimmed)}</div>`);
      }
      return;
    }

    html.push(`<div class="tap-line${isSyl ? ' syl-mode' : ''}" data-tap-line="${lineIdx}">${buildTapLineInnerHtml(line, lineIdx)}</div>`);
  });

  container.innerHTML = html.join('');
}

function updateTapLine(lineIdx, mutator) {
  const prevContent = $('edContent').value;
  const lines = prevContent.replace(/\r\n?/g, '\n').split('\n');
  if (lineIdx < 0 || lineIdx >= lines.length) return;

  const tokens = tokenizeLyricLineForTap(lines[lineIdx], state.tapGranularity);
  mutator(tokens);
  const nextLine = rebuildLineFromTapTokens(tokens);
  if (nextLine === lines[lineIdx]) return;

  state.tapUndoStack.push({ content: prevContent, lineIdx });
  if (state.tapUndoStack.length > 40) state.tapUndoStack.shift();
  state.tapRedoStack = [];
  updateTapHistoryUI();

  lines[lineIdx] = nextLine;
  $('edContent').value = lines.join('\n');

  const lineEl = $('tapEditorLines')?.querySelector(`[data-tap-line="${lineIdx}"]`);
  if (lineEl) {
    lineEl.innerHTML = buildTapLineInnerHtml(nextLine, lineIdx);
  } else {
    renderTapEditor();
  }

  syncQuickChordChipsIfChanged();
}

function applyTapHistoryEntry(entry) {
  $('edContent').value = entry.content;
  const lines = entry.content.replace(/\r\n?/g, '\n').split('\n');
  const lineEl = $('tapEditorLines')?.querySelector(`[data-tap-line="${entry.lineIdx}"]`);
  if (lineEl && entry.lineIdx >= 0 && entry.lineIdx < lines.length) {
    lineEl.innerHTML = buildTapLineInnerHtml(lines[entry.lineIdx], entry.lineIdx);
  } else {
    renderTapEditor();
  }
  syncQuickChordChipsIfChanged();
}

function undoLastTapEdit() {
  if (!state.tapUndoStack.length) return;
  const entry = state.tapUndoStack.pop();
  state.tapRedoStack.push({ content: $('edContent').value, lineIdx: entry.lineIdx });
  if (state.tapRedoStack.length > 40) state.tapRedoStack.shift();
  updateTapHistoryUI();
  applyTapHistoryEntry(entry);
}

function redoLastTapEdit() {
  if (!state.tapRedoStack.length) return;
  const entry = state.tapRedoStack.pop();
  state.tapUndoStack.push({ content: $('edContent').value, lineIdx: entry.lineIdx });
  if (state.tapUndoStack.length > 40) state.tapUndoStack.shift();
  updateTapHistoryUI();
  applyTapHistoryEntry(entry);
}

// --- Visual Guitar Tab Builder ---
function initTabBuilderGrid(cols = 16) {
  state.tabCols = cols;
  state.tabGrid = Array.from({ length: 6 }, () => Array(cols).fill(''));
  state.tabSelRow = 0;
  state.tabSelCol = 0;
}

function resizeTabBuilderCols(delta) {
  const nextCols = Math.max(8, Math.min(48, state.tabCols + delta));
  if (nextCols === state.tabCols) return;
  for (let r = 0; r < 6; r++) {
    if (nextCols > state.tabCols) {
      state.tabGrid[r].push(...Array(nextCols - state.tabCols).fill(''));
    } else {
      state.tabGrid[r].length = nextCols;
    }
  }
  state.tabCols = nextCols;
  if (state.tabSelCol >= nextCols) state.tabSelCol = nextCols - 1;
  renderTabBuilderGrid();
}

function renderTabFretKeypad() {
  const frets = [...Array.from({ length: 23 }, (_, i) => String(i)), 'x'];
  $('tabFretKeypad').innerHTML = frets
    .map(f => `<button type="button" class="tab-key" data-fret="${f}">${f}</button>`)
    .join('');
}

function renderTabBuilderGrid() {
  const rowsHtml = TAB_STRINGS.map((strName, r) => {
    const cells = state.tabGrid[r].map((val, c) => {
      const sel = r === state.tabSelRow && c === state.tabSelCol ? ' selected' : '';
      const hasVal = val ? ' has-val' : '';
      const bar = c > 0 && c % 8 === 0 ? ' bar-divider' : '';
      return `<button type="button" class="tab-cell${sel}${hasVal}${bar}" data-cell="${r}:${c}">${escapeHtml(val || '–')}</button>`;
    }).join('');
    return `<div class="tab-grid-row"><span class="tab-string-label">${strName}</span>${cells}</div>`;
  }).join('');

  $('tabBuilderGrid').innerHTML = rowsHtml;
}

function updateTabStackButtonUI() {
  const btn = $('btnTabStackMode');
  if (!btn) return;
  btn.textContent = state.tabStackMode ? 'Stack: On' : 'Stack: Off';
  btn.classList.toggle('active', state.tabStackMode);
  btn.setAttribute('aria-pressed', String(state.tabStackMode));
}

function applyTabFret(fret) {
  const r = state.tabSelRow;
  const c = state.tabSelCol;
  const cur = state.tabGrid[r][c] || '';

  if (/[hp/\\b]$/.test(cur)) {
    state.tabGrid[r][c] = cur + fret;
  } else {
    state.tabGrid[r][c] = fret;
  }

  if (!state.tabStackMode && state.tabSelCol < state.tabCols - 1) {
    state.tabSelCol++;
  }
  renderTabBuilderGrid();
}

function applyTabTech(tech) {
  let r = state.tabSelRow;
  let c = state.tabSelCol;

  if (!state.tabGrid[r][c] && c > 0 && state.tabGrid[r][c - 1]) {
    c = c - 1;
    state.tabSelCol = c;
  }

  const cur = state.tabGrid[r][c] || '';
  if (!cur) {
    showToast('Tap a fret number first');
    return;
  }

  if (tech === '~') {
    state.tabGrid[r][c] = cur.endsWith('~') ? cur : cur + '~';
    if (!state.tabStackMode && state.tabSelCol < state.tabCols - 1) state.tabSelCol++;
  } else {
    state.tabGrid[r][c] = cur.replace(/[hp/\\b]$/, '') + tech;
  }
  renderTabBuilderGrid();
}

function formatTabBuilderOutput() {
  let lastUsed = -1;
  for (let c = state.tabCols - 1; c >= 0; c--) {
    if (state.tabGrid.some(row => row[c])) {
      lastUsed = c;
      break;
    }
  }
  const usedCols = Math.max(8, lastUsed + 1);

  const colWidths = [];
  for (let c = 0; c < usedCols; c++) {
    let maxLen = 1;
    for (let r = 0; r < 6; r++) {
      const len = (state.tabGrid[r][c] || '').length;
      if (len > maxLen) maxLen = len;
    }
    colWidths.push(maxLen + 1);
  }

  const outLines = TAB_STRINGS.map((strName, r) => {
    let line = `${strName}|-`;
    for (let c = 0; c < usedCols; c++) {
      if (c > 0 && c % 8 === 0) line += '|-';
      const val = state.tabGrid[r][c] || '';
      const w = colWidths[c];
      line += val + '-'.repeat(Math.max(1, w - val.length));
    }
    line += '|';
    return line;
  });

  return `{sot}\n${outLines.join('\n')}\n{eot}\n`;
}

function openTabBuilderModal() {
  if (!state.tabGrid.length) initTabBuilderGrid(16);
  updateTabStackButtonUI();
  renderTabBuilderGrid();
  openModal('modalTabBuilder');
}

// ============================================================
// 12. SHARE MODAL (SIGNED-IN USERS ONLY)
// ============================================================
function openShareModal() {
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
    openModal('modalShare');
    return;
  }

  $('shareToggleRow').classList.remove('hidden');
  if (!state.fbReady || !state.user) {
    $('shareToggle').checked = false;
    $('shareToggle').disabled = true;
    $('shareLinkBox').classList.add('hidden');
    $('shareStatusHint').textContent = 'Connect online and sign in to Cloud Sync in Settings to generate a public read-only link for friends.';
    openModal('modalShare');
    return;
  }

  $('shareToggle').disabled = false;
  $('shareToggle').checked = Boolean(song.isPublic);
  $('shareStatusHint').textContent = 'Anyone with the link can view, transpose, and auto-scroll this personal song without logging in.';
  updateShareLinkUI(song);
  openModal('modalShare');
}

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

// ============================================================
// 13. BACKUP & BATCHED RESTORE (PERSONAL & ADMIN LIBRARY)
// ============================================================
function downloadJsonFile(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportBackupJson(source = 'personal') {
  if (!isSignedIn()) {
    promptSignIn('Sign in to download your backup');
    return;
  }
  if (source === 'library' && !isAdmin()) {
    showToast('Admin access required');
    return;
  }

  const songs = source === 'library' ? state.librarySongs : state.personalSongs;
  const dateStr = new Date().toISOString().slice(0, 10);
  const prefix = source === 'library' ? 'delights-chords-library' : 'delights-chords-backup';

  downloadJsonFile({
    app: 'Delights Chords',
    scope: source,
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    songs
  }, `${prefix}-${dateStr}.json`);

  showToast(source === 'library' ? 'Library backup downloaded' : 'Backup downloaded');
}

async function handleRestoreFile(file, targetSource = 'personal') {
  if (!isSignedIn()) {
    promptSignIn('Sign in to restore a backup');
    return;
  }
  if (targetSource === 'library' && !isAdmin()) {
    showToast('Admin access required');
    return;
  }

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incomingRaw = Array.isArray(parsed) ? parsed : parsed?.songs;
    const incoming = Array.isArray(incomingRaw)
      ? incomingRaw.filter(item =>
          item && typeof item === 'object' &&
          (String(item.title || '').trim() || String(item.content || '').trim())
        )
      : [];

    if (!incoming.length) {
      showToast('No valid songs found in backup file');
      return;
    }

    const label = targetSource === 'library' ? 'Public Library' : 'My Songs';
    const ok = await showConfirm({
      title: `Restore to ${label}`,
      message: `Merge ${incoming.length} song${incoming.length === 1 ? '' : 's'} from "${file.name}" into ${label}? Existing songs with matching IDs will be updated.`,
      okText: 'Restore',
      danger: false
    });
    if (!ok) return;

    const now = Date.now();
    const baseList = targetSource === 'library' ? state.librarySongs : state.personalSongs;
    const songMap = new Map(baseList.map(s => [s.id, s]));
    const restoredList = [];

    for (const item of incoming) {
      const clean = normalizeSong({
        ...item,
        source: targetSource,
        isPublic: targetSource === 'library' ? false : Boolean(item?.isPublic),
        updatedAt: Number(item?.updatedAt) || now
      }, targetSource);
      songMap.set(clean.id, clean);
      if (targetSource === 'personal') {
        state.dirtyIds.add(clean.id);
        state.deletedIds.delete(clean.id);
      }
      restoredList.push(clean);
    }

    if (targetSource === 'library') {
      if (!state.fbReady || !state.user) {
        showToast('Cloud connection required to restore to Library');
        return;
      }
      const { doc, writeBatch } = state.fb.fsMod;
      const CHUNK = 400;
      for (let i = 0; i < restoredList.length; i += CHUNK) {
        const slice = restoredList.slice(i, i + CHUNK);
        const batch = writeBatch(state.db);
        for (const s of slice) {
          batch.set(doc(state.db, 'library_songs', s.id), s);
        }
        await batch.commit();
      }
      state.librarySongs = Array.from(songMap.values());
      saveLocalLibrary();
      updateAdminToolsUI();
    } else {
      state.personalSongs = Array.from(songMap.values());
      saveLocalPersonalSongs();
      savePendingQueues();

      if (state.fbReady && state.user) {
        const { doc } = state.fb.fsMod;
        const uid = state.user.uid;
        const ops = restoredList.map(s => ({
          id: s.id,
          type: 'set',
          ref: doc(state.db, 'users', uid, 'songs', s.id),
          data: s
        }));
        const committed = await commitBatchOps(ops);
        for (const op of committed) state.dirtyIds.delete(op.id);
        savePendingQueues();
      }
    }

    state.activeSource = targetSource;
    setView('library');
    showToast(`Restored ${restoredList.length} song${restoredList.length === 1 ? '' : 's'} to ${label}`);
    closeModal('modalSettings');
  } catch (err) {
    console.error('Restore error:', err);
    showToast('Could not restore backup file');
  }
}

// ============================================================
// 14. EVENT WIRING
// ============================================================
function bindEvents() {
  // Block text selection, long-press menu & copy outside editable inputs/editors
  document.addEventListener('selectstart', e => {
    if (!isEditableTarget(e.target)) e.preventDefault();
  });

  document.addEventListener('contextmenu', e => {
    if (!isEditableTarget(e.target)) e.preventDefault();
  });

  document.addEventListener('copy', e => {
    if (!isEditableTarget(e.target) && !isEditableTarget(document.activeElement)) {
      e.preventDefault();
    }
  });

  // Close header song menu when clicking outside
  document.addEventListener('click', e => {
    if (state.songMenuOpen && !e.target.closest('#songMenuWrap')) {
      closeSongMenu();
    }
  });

  $('btnBack').addEventListener('click', e => {
    blurEl(e.currentTarget);
    goBack();
  });

  const handleAddSongClick = e => {
    blurEl(e.currentTarget);
    if (!isSignedIn()) {
      promptSignIn('Sign in to add your own songs');
      return;
    }
    openEditor(null);
  };
  $('btnAddSong').addEventListener('click', handleAddSongClick);
  $('btnEmptyAdd').addEventListener('click', handleAddSongClick);

  // Header Song Action Dropdown Menu (⋮)
  $('btnSongMenu').addEventListener('click', e => {
    e.stopPropagation();
    blurEl(e.currentTarget);
    toggleSongMenu();
  });

  $('btnPracticeSong').addEventListener('click', () => {
    closeSongMenu();
    const song = getActiveSong();
    if (!song) return;

    const res = loadSongIntoPractice({
      chords: state.currentRenderedChords,
      strumming: song.strumming,
      strumGrid: song.strumGrid,
      timeSig: song.timeSig || '4/4',
      bpm: song.bpm
    });

    if (!res.loadedChords && !res.loadedStrum) {
      showToast('This song needs at least 2 chords or a strumming pattern to practice');
      return;
    }

    stopAutoScroll({ stopMetro: state.songBpmMetroActive, allowReload: false });
    state.chordsMode = 'practice';
    state.historyDepth = 0;
    navigateToMainTab('chords');

    if (res.loadedChords && res.loadedStrum) {
      showToast(`Loaded "${song.title}" chords & strumming into Practice`);
    } else if (res.loadedChords) {
      showToast(`Loaded "${song.title}" chords into Practice`);
    } else {
      showToast(`Loaded "${song.title}" strumming into Practice`);
    }
  });

  $('btnEditSong').addEventListener('click', () => {
    closeSongMenu();
    const song = getActiveSong();
    if (song && canEditSong(song)) openEditor(song);
  });

  $('btnShareSong').addEventListener('click', () => {
    closeSongMenu();
    openShareModal();
  });

  $('btnCopyToLibrary').addEventListener('click', () => {
    closeSongMenu();
    copyCurrentSongToLibrary();
  });

  $('btnSaveSharedCopy').addEventListener('click', async e => {
    const btn = e.currentTarget;
    blurEl(btn);
    if (state.savingSong || !state.sharedSong) return;
    if (!isSignedIn()) {
      promptSignIn('Sign in to save a copy to My Songs');
      return;
    }

    state.savingSong = true;
    btn.disabled = true;
    try {
      const copy = normalizeSong({
        ...state.sharedSong,
        id: generateId(),
        source: 'personal',
        isPublic: false,
        favorite: false,
        updatedAt: Date.now()
      }, 'personal');
      const saved = await persistSong(copy, 'personal');
      if (!saved) return;
      state.sharedSong = null;
      state.activeSource = 'personal';
      history.replaceState({ view: 'song', songId: saved.id, source: 'personal' }, '', window.location.pathname);
      showToast('Saved to My Songs');
      openSong(saved, false, { pushHistory: false });
    } catch (err) {
      console.error('Save shared copy error:', err);
      showToast('Could not save copy');
    } finally {
      state.savingSong = false;
      btn.disabled = false;
    }
  });

  $('btnSettings').addEventListener('click', e => {
    blurEl(e.currentTarget);
    openModal('modalSettings');
  });

  // Bottom Navigation Tabs (Library | My Songs | Chords | Tuner | Metronome)
  $('bottomNav').addEventListener('click', e => {
    const btn = e.target.closest('[data-nav]');
    if (!btn) return;
    blurEl(btn);
    navigateToMainTab(btn.dataset.nav);
  });

  // Custom Confirm Modal controls
  $('btnCloseConfirm').addEventListener('click', () => resolveConfirm(false));
  $('btnConfirmCancel').addEventListener('click', () => resolveConfirm(false));
  $('btnConfirmOk').addEventListener('click', () => resolveConfirm(true));
  $('modalConfirm').addEventListener('click', e => {
    if (e.target === e.currentTarget) resolveConfirm(false);
  });

  // Library search & filters
  $('searchInput').addEventListener('input', e => {
    state.search = e.target.value;
    $('btnClearSearch').classList.toggle('hidden', !state.search);
    renderLibrary();
  });

  $('btnClearSearch').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.search = '';
    $('searchInput').value = '';
    $('btnClearSearch').classList.add('hidden');
    renderLibrary();
  });

  $('btnFilterFav').addEventListener('click', e => {
    blurEl(e.currentTarget);
    if (!isSignedIn()) {
      promptSignIn('Sign in to filter Favorites');
      return;
    }
    state.onlyFav = !state.onlyFav;
    e.currentTarget.classList.toggle('active', state.onlyFav);
    e.currentTarget.setAttribute('aria-pressed', String(state.onlyFav));
    renderLibrary();
  });

  $('keyFilterSelect').addEventListener('change', e => {
    blurEl(e.currentTarget);
    state.selectedKey = e.target.value;
    renderLibrary();
  });

  $('sortSelect').addEventListener('change', e => {
    blurEl(e.currentTarget);
    state.sortBy = e.target.value;
    renderLibrary();
  });

  $('tagFilterRow').addEventListener('click', e => {
    const btn = e.target.closest('[data-tag]');
    if (!btn) return;
    blurEl(btn);
    state.selectedTag = btn.dataset.tag;
    renderLibrary();
  });

  $('songList').addEventListener('click', async e => {
    const favBtn = e.target.closest('[data-fav-id]');
    if (favBtn) {
      e.stopPropagation();
      blurEl(favBtn);
      if (!isSignedIn()) {
        promptSignIn('Sign in to save Favorites');
        return;
      }
      const song = getSongById(favBtn.dataset.favId, favBtn.dataset.favSource);
      if (song) {
        const eff = getEffectiveSongPrefs(song);
        await saveUserSongPrefs(song.id, { favorite: !eff.favorite });
        renderLibrary();
      }
      return;
    }
    const card = e.target.closest('[data-song-id]');
    if (card) {
      const song = getSongById(card.dataset.songId, card.dataset.songSource);
      if (song) openSong(song, false);
    }
  });

  $('songList').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target.closest('[data-fav-id]')) return;
    const card = e.target.closest('[data-song-id]');
    if (!card) return;
    e.preventDefault();
    const song = getSongById(card.dataset.songId, card.dataset.songSource);
    if (song) openSong(song, false);
  });

  // Chords Tab: Browse | Practice Switcher
  $('chordsModeTabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-chords-mode]');
    if (!btn) return;
    blurEl(btn);
    const next = btn.dataset.chordsMode === 'practice' ? 'practice' : 'browse';
    if (next === state.chordsMode) return;
    state.chordsMode = next;
    syncChordsModeUI();
  });

  // Chords Library controls
  $('chordSearchInput').addEventListener('input', e => {
    state.chordLibSearch = e.target.value;
    $('btnClearChordSearch').classList.toggle('hidden', !state.chordLibSearch);
    renderChordsLibrary();
  });

  $('btnClearChordSearch').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.chordLibSearch = '';
    $('chordSearchInput').value = '';
    $('btnClearChordSearch').classList.add('hidden');
    renderChordsLibrary();
  });

  $('chordRootRow').addEventListener('click', e => {
    const btn = e.target.closest('[data-chord-root]');
    if (!btn) return;
    blurEl(btn);
    state.chordLibRoot = btn.dataset.chordRoot;
    if (state.chordLibSearch) {
      state.chordLibSearch = '';
      $('chordSearchInput').value = '';
      $('btnClearChordSearch').classList.add('hidden');
    }
    renderChordsLibrary();
  });

  $('chordCatRow').addEventListener('click', e => {
    const btn = e.target.closest('[data-chord-cat]');
    if (!btn) return;
    blurEl(btn);
    state.chordLibCat = btn.dataset.chordCat;
    if (state.chordLibSearch) {
      state.chordLibSearch = '';
      $('chordSearchInput').value = '';
      $('btnClearChordSearch').classList.add('hidden');
    }
    renderChordsLibrary();
  });

  $('chordInKeyBar').addEventListener('click', e => {
    const btn = e.target.closest('[data-key-qual]');
    if (!btn) return;
    blurEl(btn);
    state.chordLibKeyQual = btn.dataset.keyQual === 'minor' ? 'minor' : 'major';
    renderChordsLibrary();
  });

  $('chordLibGrid').addEventListener('click', e => {
    const card = e.target.closest('[data-chord]');
    if (!card) return;
    openChordModal(card.dataset.chord);
  });

  $('chordLibGrid').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('[data-chord]');
    if (!card) return;
    e.preventDefault();
    openChordModal(card.dataset.chord);
  });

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
      navigateToMainTab('tuner');
      showToast(`Tuner set to ${TUNING_PRESETS[presetKey].label}`);
    }
  });

  // Song performance controls (Favorite & Chords toggles preserve active Mic Chord tracking)
  $('btnToggleFav').addEventListener('click', async e => {
    blurEl(e.currentTarget);
    const song = getActiveSong();
    if (!song || state.sharedSong) return;
    if (!isSignedIn()) {
      promptSignIn('Sign in to save Favorites');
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
      promptSignIn('Sign in to save your transpose, capo & speed preferences');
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
  $('btnCloseChordModal').addEventListener('click', () => closeModal('modalChord'));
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

  // Editor Time Signature & Strumming Builder
  $('edTimeSig').addEventListener('change', e => {
    blurEl(e.currentTarget);
    renderEditorStrumPreview();
  });

  $('edStrumming').addEventListener('input', renderEditorStrumPreview);
  $('edStrummingHalf').addEventListener('input', renderEditorStrumPreview);

  $('edStrumGrid').addEventListener('change', e => {
    blurEl(e.currentTarget);
    const prevGrid = state.edLastStrumGrid || 'auto';
    const nextGrid = e.target.value || 'auto';
    const timeSig = $('edTimeSig')?.value || '4/4';
    state.edLastStrumGrid = nextGrid;

    if ($('edStrumming').value.trim()) {
      $('edStrumming').value = remapStrumSteps($('edStrumming').value, prevGrid, nextGrid, false, timeSig);
    }
    if ($('edStrummingHalf').value.trim()) {
      $('edStrummingHalf').value = remapStrumSteps($('edStrummingHalf').value, prevGrid, nextGrid, true, timeSig);
    }
    renderEditorStrumPreview();
  });

  $('edStrumPreview').addEventListener('click', e => {
    const clearBtn = e.target.closest('[data-strum-clear]');
    if (clearBtn) {
      blurEl(clearBtn);
      if (clearBtn.dataset.strumClear === 'half') {
        $('edStrummingHalf').value = '';
      } else {
        $('edStrumming').value = '';
      }
      renderEditorStrumPreview();
      return;
    }

    const slotBtn = e.target.closest('[data-strum-slot]');
    if (!slotBtn) return;
    blurEl(slotBtn);

    const slotIdx = Number(slotBtn.dataset.strumSlot);
    const target = slotBtn.dataset.strumTarget === 'half' ? 'half' : 'main';
    const isHalfBar = target === 'half';
    const inputEl = isHalfBar ? $('edStrummingHalf') : $('edStrumming');
    const grid = $('edStrumGrid').value || 'auto';
    const timeSig = $('edTimeSig')?.value || '4/4';

    const nextVal = cycleStrumSlot(inputEl.value, slotIdx, grid, isHalfBar, timeSig);
    if (nextVal === null) return;
    inputEl.value = nextVal;
    renderEditorStrumPreview();
  });

  $('strumQuickBtns').addEventListener('click', e => {
    const presetBtn = e.target.closest('[data-strum-preset]');
    if (!presetBtn) return;
    blurEl(presetBtn);
    $('edStrumming').value = presetBtn.dataset.strumPreset;
    const presetGrid = presetBtn.dataset.strumPresetGrid;
    if (presetGrid && VALID_STRUM_GRIDS.has(presetGrid)) {
      $('edStrumGrid').value = presetGrid;
      state.edLastStrumGrid = presetGrid;
    }
    renderEditorStrumPreview();
  });

  $('edKey').addEventListener('change', () => {
    const chords = getChordsForKey($('edKey').value || 'G');
    if (chords.length) {
      state.tapActiveChord = chords[0];
    }
    if (state.editorMode === 'tap') {
      syncTapActiveChordUI();
    } else {
      $('tapActiveChordDisplay').textContent = state.tapActiveChord;
      renderQuickChordChips();
    }
  });

  // Editor Permanent Transpose (Key − / Key +)
  $('btnEdTransDown').addEventListener('click', e => {
    blurEl(e.currentTarget);
    transposeEditorSheet(-1);
  });

  $('btnEdTransUp').addEventListener('click', e => {
    blurEl(e.currentTarget);
    transposeEditorSheet(1);
  });

  $('edContent').addEventListener('input', () => {
    syncEditorCursorTracking();
    clearTapHistory();
    clearTimeout(quickChipsTimer);
    quickChipsTimer = setTimeout(() => {
      if (state.view === 'editor') renderQuickChordChips();
    }, 250);
  });

  for (const evt of ['click', 'keyup', 'select', 'blur']) {
    $('edContent').addEventListener(evt, syncEditorCursorTracking);
  }

  // Keep textarea focus & keyboard state untouched when tapping quick preset chips
  $('quickChordChips').addEventListener('mousedown', e => {
    if (e.target.closest('button')) {
      e.preventDefault();
    }
  });

  $('quickChordChips').addEventListener('click', e => {
    const chordBtn = e.target.closest('[data-chord-chip]');
    if (chordBtn) {
      if (document.activeElement === chordBtn) blurEl(chordBtn);
      const chord = chordBtn.dataset.chordChip;
      if (state.editorMode === 'tap') {
        state.tapActiveChord = chord;
        syncTapActiveChordUI();
      } else {
        if (state.editorMode !== 'text') setEditorMode('text');
        insertAtCursor($('edContent'), `[${chord}]`);
        clearTapHistory();
      }
      return;
    }

    const artBtn = e.target.closest('[data-art-suffix]');
    if (artBtn) {
      if (document.activeElement === artBtn) blurEl(artBtn);
      const suffix = artBtn.dataset.artSuffix;
      if (state.editorMode === 'tap') {
        const parsed = parseChordToken(state.tapActiveChord);
        if (parsed.playable && parsed.base) {
          const targetArt = suffix === '*' ? 'strum' : 'mute';
          state.tapActiveChord = parsed.art === targetArt ? parsed.base : `${parsed.base}${suffix}`;
          syncTapActiveChordUI();
        } else {
          showToast('Select a chord first');
        }
      } else {
        if (state.editorMode !== 'text') setEditorMode('text');
        applyArticulationAtCursor($('edContent'), suffix);
        clearTapHistory();
      }
      return;
    }

    const ncBtn = e.target.closest('[data-nc-chip]');
    if (ncBtn) {
      if (document.activeElement === ncBtn) blurEl(ncBtn);
      if (state.editorMode === 'tap') {
        state.tapActiveChord = 'N.C.';
        syncTapActiveChordUI();
      } else {
        if (state.editorMode !== 'text') setEditorMode('text');
        insertAtCursor($('edContent'), '[N.C.]');
        clearTapHistory();
      }
      return;
    }

    const insertBtn = e.target.closest('[data-insert]');
    if (insertBtn) {
      if (document.activeElement === insertBtn) blurEl(insertBtn);
      if (state.editorMode !== 'text') setEditorMode('text');
      const caretBack = Number(insertBtn.dataset.caretBack) || 0;
      const smartBar = insertBtn.dataset.smartBar === '1';
      insertAtCursor($('edContent'), insertBtn.dataset.insert, caretBack, { smartBar });
      clearTapHistory();
    }
  });

  $('btnToggleTapMode').addEventListener('click', e => {
    blurEl(e.currentTarget);
    setEditorMode(state.editorMode === 'tap' ? 'text' : 'tap');
  });

  $('btnTogglePreview').addEventListener('click', e => {
    blurEl(e.currentTarget);
    setEditorMode(state.editorMode === 'preview' ? 'text' : 'preview');
  });

  $('btnTapGranularity').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.tapGranularity = state.tapGranularity === 'word' ? 'syllable' : 'word';
    renderTapEditor();
  });

  $('btnTapUndo').addEventListener('click', e => {
    blurEl(e.currentTarget);
    undoLastTapEdit();
  });

  $('btnTapRedo').addEventListener('click', e => {
    blurEl(e.currentTarget);
    redoLastTapEdit();
  });

  const applyCustomTapChord = () => {
    const val = $('tapCustomChordInput').value.trim().replace(/[\[\]]/g, '');
    if (!val) return;
    state.tapActiveChord = val;
    $('tapCustomChordInput').value = '';
    syncTapActiveChordUI();
  };
  $('btnUseCustomChord').addEventListener('click', e => {
    blurEl(e.currentTarget);
    applyCustomTapChord();
  });
  $('tapCustomChordInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyCustomTapChord();
    }
  });

  $('tapEditorLines').addEventListener('click', e => {
    const removeBtn = e.target.closest('[data-tap-remove]');
    if (removeBtn) {
      const [lineIdx, tokIdx] = removeBtn.dataset.tapRemove.split(':').map(Number);
      updateTapLine(lineIdx, tokens => {
        if (tokens[tokIdx]) tokens[tokIdx].chord = '';
      });
      return;
    }

    const placeBtn = e.target.closest('[data-tap-place]');
    if (placeBtn) {
      const [lineIdx, tokIdx] = placeBtn.dataset.tapPlace.split(':').map(Number);
      updateTapLine(lineIdx, tokens => {
        if (tokens[tokIdx] && !tokens[tokIdx].isBar) {
          tokens[tokIdx].chord = tokens[tokIdx].chord === state.tapActiveChord ? '' : state.tapActiveChord;
        }
      });
      return;
    }

    const appendBtn = e.target.closest('[data-tap-append]');
    if (appendBtn) {
      const lineIdx = Number(appendBtn.dataset.tapAppend);
      updateTapLine(lineIdx, tokens => {
        if (tokens.length && !tokens[tokens.length - 1].isSpace) {
          tokens.push({ chord: '', text: ' ', isSpace: true });
        }
        tokens.push({ chord: state.tapActiveChord, text: '' });
      });
    }
  });

  // Visual Tab Builder Modal controls
  $('btnOpenTabBuilder').addEventListener('click', e => {
    blurEl(e.currentTarget);
    openTabBuilderModal();
  });
  $('btnCloseTabBuilder').addEventListener('click', () => closeModal('modalTabBuilder'));
  $('btnCancelTabBuilder').addEventListener('click', () => closeModal('modalTabBuilder'));
  $('btnTabStackMode').addEventListener('click', e => {
    blurEl(e.currentTarget);
    state.tabStackMode = !state.tabStackMode;
    updateTabStackButtonUI();
  });
  $('btnTabAddCols').addEventListener('click', e => {
    blurEl(e.currentTarget);
    resizeTabBuilderCols(4);
  });
  $('btnTabRemoveCols').addEventListener('click', e => {
    blurEl(e.currentTarget);
    resizeTabBuilderCols(-4);
  });
  $('btnTabClearAll').addEventListener('click', e => {
    blurEl(e.currentTarget);
    initTabBuilderGrid(state.tabCols);
    renderTabBuilderGrid();
  });

  $('tabBuilderGrid').addEventListener('click', e => {
    const cell = e.target.closest('[data-cell]');
    if (!cell) return;
    const [r, c] = cell.dataset.cell.split(':').map(Number);
    state.tabSelRow = r;
    state.tabSelCol = c;
    renderTabBuilderGrid();
  });

  $('tabFretKeypad').addEventListener('click', e => {
    const btn = e.target.closest('[data-fret]');
    if (!btn) return;
    blurEl(btn);
    applyTabFret(btn.dataset.fret);
  });

  $('tabTechKeypad').addEventListener('click', e => {
    const techBtn = e.target.closest('[data-tech]');
    if (techBtn) {
      blurEl(techBtn);
      applyTabTech(techBtn.dataset.tech);
      return;
    }
    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;
    blurEl(actionBtn);
    const action = actionBtn.dataset.action;
    if (action === 'clear') {
      state.tabGrid[state.tabSelRow][state.tabSelCol] = '';
      renderTabBuilderGrid();
    } else if (action === 'prev') {
      if (state.tabSelCol > 0) state.tabSelCol--;
      renderTabBuilderGrid();
    } else if (action === 'next') {
      if (state.tabSelCol < state.tabCols - 1) state.tabSelCol++;
      renderTabBuilderGrid();
    }
  });

  $('btnInsertTabBuilder').addEventListener('click', () => {
    const tabText = formatTabBuilderOutput();
    const ed = $('edContent');
    clearTapHistory();
    if (state.editorMode !== 'text') {
      ed.value = ed.value.trim() ? `${ed.value.trim()}\n\n${tabText}` : tabText;
      syncEditorCursorTracking();
      if (state.editorMode === 'tap') renderTapEditor();
      else if (state.editorMode === 'preview') setEditorMode('preview');
    } else {
      const pos = Number.isFinite(state.edSelStart) ? state.edSelStart : (ed.selectionStart ?? ed.value.length);
      const prefix = ed.value && !ed.value.slice(0, pos).endsWith('\n') ? '\n' : '';
      insertAtCursor(ed, prefix + tabText);
    }
    closeModal('modalTabBuilder');
    showToast('Tab inserted');
  });

  $('btnOpenPaste').addEventListener('click', e => {
    blurEl(e.currentTarget);
    $('pasteRawInput').value = '';
    openModal('modalPaste');
  });

  $('btnClosePasteModal').addEventListener('click', () => closeModal('modalPaste'));
  $('btnCancelPaste').addEventListener('click', () => closeModal('modalPaste'));
  $('btnApplyPaste').addEventListener('click', () => {
    const converted = convertChordsOverLyrics($('pasteRawInput').value);
    const ed = $('edContent');
    clearTapHistory();
    ed.value = ed.value.trim() ? `${ed.value.trim()}\n\n${converted}` : converted;
    state.edSelStart = ed.value.length;
    state.edSelEnd = state.edSelStart;
    renderQuickChordChips();
    if (state.editorMode === 'tap') renderTapEditor();
    else if (state.editorMode === 'preview') setEditorMode('preview');
    closeModal('modalPaste');
    showToast('Converted to ChordPro');
  });

  $('btnCancelEdit').addEventListener('click', goBack);

  $('btnDeleteSong').addEventListener('click', async () => {
    if (!state.editingSongId || state.savingSong) return;
    const origin = state.editingOriginSource || 'personal';
    const song = getSongById(state.editingSongId, origin);
    const ok = await showConfirm({
      title: 'Delete Song',
      message: `Delete "${song ? song.title : 'this song'}" permanently from ${origin === 'library' ? 'Library' : 'My Songs'}? This cannot be undone.`,
      okText: 'Delete',
      danger: true,
      skipHistoryOnOk: true
    });
    if (!ok) return;

    try {
      await removeSong(state.editingSongId, origin);
      state.editingSongId = null;
      state.editingOriginSource = null;
      state.currentSongId = null;
      state.currentSongSource = null;
      state.directLibrarySong = null;
      state.editorSnapshot = '';
      showToast('Song deleted');

      const steps = state.historyDepth + 1;
      state.historyDepth = 0;
      state.forceLibraryOnPop = true;
      history.go(-steps);
    } catch (err) {
      console.error('Delete song error:', err);
      state.ignoreNextPop = true;
      history.back();
      showToast(`Delete failed: ${err?.code || err?.message || 'Permission denied'}`);
    }
  });

  $('songForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (state.savingSong) return;
    if (!isSignedIn()) {
      promptSignIn('Sign in to save songs');
      return;
    }

    const title = $('edTitle').value.trim();
    if (!title) {
      showToast('Please enter a song title');
      $('edTitle').focus();
      return;
    }

    const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
    state.savingSong = true;
    if (submitBtn) submitBtn.disabled = true;

    const origin = state.editingOriginSource;
    const existing = state.editingSongId ? getSongById(state.editingSongId, origin) : null;
    const targetDest = existing ? (origin === 'library' && isAdmin() ? 'library' : 'personal') : 'personal';

    const tags = $('edTags').value
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);

    const nextKey = $('edKey').value;
    const nextCapo = Math.max(0, Math.min(11, Number($('edCapo').value) || 0));
    const keyChanged = Boolean(existing && normalizeEditorKey(existing.key) !== nextKey);
    const capoChanged = Boolean(existing && (Number(existing.capo) || 0) !== nextCapo);

    const payload = normalizeSong({
      ...(existing || {}),
      id: existing ? existing.id : generateId(),
      source: targetDest,
      title,
      artist: $('edArtist').value.trim(),
      key: nextKey,
      transposeOffset: keyChanged ? 0 : (existing ? existing.transposeOffset : 0),
      capo: nextCapo,
      bpm: $('edBpm').value ? Number($('edBpm').value) : null,
      timeSig: $('edTimeSig').value || '4/4',
      tuning: $('edTuning').value || 'Standard',
      strumGrid: $('edStrumGrid').value || 'auto',
      strumming: $('edStrumming').value.trim(),
      strummingHalf: $('edStrummingHalf').value.trim(),
      tags,
      notes: $('edNotes').value.trim(),
      content: $('edContent').value
    }, targetDest);

    try {
      const saved = await persistSong(payload, targetDest);
      if (!saved) return;

      if ((keyChanged || capoChanged) && state.songPrefs[saved.id]) {
        const removeKeys = [];
        if (keyChanged) removeKeys.push('transposeOffset');
        if (capoChanged) removeKeys.push('capo');
        await saveUserSongPrefs(saved.id, {}, removeKeys);
      }

      state.editorSnapshot = '';
      state.activeSource = targetDest;
      showToast(existing ? 'Song updated' : 'Added to My Songs');

      if (applyPendingReloadIfIdle()) return;

      if (existing && state.historyDepth > 0) {
        state.openSongAfterPop = saved;
        history.back();
      } else {
        history.replaceState({ view: 'song', songId: saved.id, source: targetDest }, '');
        openSong(saved, false, { pushHistory: false });
      }
    } catch (err) {
      console.error('Save song error:', err);
      showToast(`Could not save: ${err?.code || err?.message || 'Permission denied'}`);
    } finally {
      state.savingSong = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Share modal controls
  $('btnCloseShareModal').addEventListener('click', () => closeModal('modalShare'));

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

  // Settings & Auth controls
  $('btnCloseSettings').addEventListener('click', () => closeModal('modalSettings'));

  $('emailAuthForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!state.fbReady) {
      setAuthStatus('Firebase is not connected yet. Check your internet connection.');
      return;
    }
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    if (!email || password.length < 6) {
      setAuthStatus('Enter a valid email and password (at least 6 characters).');
      return;
    }
    try {
      setAuthStatus('');
      await state.fb.authMod.signInWithEmailAndPassword(state.auth, email, password);
      clearAuthInputs();
      showToast('Signed in');
      closeModal('modalSettings');
    } catch (err) {
      setAuthStatus(`Sign in failed: ${err.code || err.message}`);
    }
  });

  $('btnEmailSignUp').addEventListener('click', async () => {
    if (!state.fbReady) {
      setAuthStatus('Firebase is not connected yet. Check your internet connection.');
      return;
    }
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    if (!email || password.length < 6) {
      setAuthStatus('Enter a valid email and password (at least 6 characters).');
      return;
    }
    try {
      setAuthStatus('');
      await state.fb.authMod.createUserWithEmailAndPassword(state.auth, email, password);
      clearAuthInputs();
      showToast('Account created');
      closeModal('modalSettings');
    } catch (err) {
      setAuthStatus(`Sign up failed: ${err.code || err.message}`);
    }
  });

  $('btnSignOut').addEventListener('click', async () => {
    const pendingCount = state.dirtyIds.size + state.deletedIds.size + state.dirtyPrefIds.size;
    if (pendingCount > 0) {
      const ok = await showConfirm({
        title: 'Unsynced Offline Changes',
        message: `You have ${pendingCount} unsynced change${pendingCount === 1 ? '' : 's'} that have not been uploaded yet. Signing out now will permanently discard them. Continue?`,
        okText: 'Sign Out Anyway',
        danger: true
      });
      if (!ok) return;
    }

    window.google?.accounts?.id?.disableAutoSelect?.();
    clearAuthInputs();
    clearLocalUserCache();
    state.offlineUser = null;

    if (state.fbReady && state.user) {
      await state.fb.authMod.signOut(state.auth);
    } else {
      state.wasSignedIn = false;
      state.onlyFav = false;
      $('btnFilterFav').classList.remove('active');
      $('btnFilterFav').setAttribute('aria-pressed', 'false');
      updateAuthUI();
      updateSyncPill();
      if (state.view === 'library') renderLibrary();
      else updateBottomNavUI();
    }
    showToast('Signed out');
  });

  // Save Performance & Display Settings (preserves currently toggled Chords/Strum strips unless defaults changed)
  $('btnSaveSettings').addEventListener('click', () => {
    const prevShowChords = Boolean(state.prefs.showChordsBar);
    const prevShowStrum = Boolean(state.prefs.showStrumBar);
    const prevCapoTranspose = Boolean(state.prefs.capoTranspose);
    const prevLeftHanded = Boolean(state.prefs.leftHanded);

    state.prefs.showChordsBar = Boolean($('prefShowChordsBar').checked);
    state.prefs.showStrumBar = Boolean($('prefShowStrumBar').checked);
    state.prefs.countdown = Boolean($('prefCountdown').checked);
    state.prefs.capoTranspose = Boolean($('prefCapoTranspose').checked);
    state.prefs.keepAwake = Boolean($('prefKeepAwake').checked);
    state.prefs.leftHanded = Boolean($('prefLeftHanded').checked);
    savePrefs();

    setWakeLockHolder('songView', state.view === 'song' && state.prefs.keepAwake);

    if (state.view === 'song') {
      const active = getActiveSong();
      if (state.prefs.showChordsBar !== prevShowChords) {
        state.showChordsBar = state.prefs.showChordsBar;
      }
      if (state.prefs.showStrumBar !== prevShowStrum) {
        state.showStrumBar = Boolean(state.prefs.showStrumBar && hasAnyStrumming(active));
      }
      if (active) {
        if (state.prefs.capoTranspose !== prevCapoTranspose) {
          renderSongView(active, false);
        } else {
          if (state.prefs.showChordsBar !== prevShowChords || state.prefs.leftHanded !== prevLeftHanded) {
            renderChordsUsedStrip(state.currentRenderedChords);
          }
          if (state.prefs.showStrumBar !== prevShowStrum) {
            renderStrummingStrip(active);
          }
        }
      }
    } else if (state.view === 'chords') {
      if (state.chordsMode === 'practice') refreshPracticeView();
      else renderChordsLibrary();
    }

    if (!$('modalChord').classList.contains('hidden')) {
      renderChordModalVoicing();
    }

    showToast('Settings saved');
    closeModal('modalSettings');
  });

  // Personal Backup
  $('btnExportJson').addEventListener('click', () => exportBackupJson('personal'));
  $('btnRestoreJson').addEventListener('click', () => {
    if (!isSignedIn()) {
      promptSignIn('Sign in to restore a backup');
      return;
    }
    $('restoreFileInput').click();
  });
  $('restoreFileInput').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (file) handleRestoreFile(file, 'personal');
    e.target.value = '';
  });

  // Admin Library Backup
  $('btnExportLibrary').addEventListener('click', () => exportBackupJson('library'));
  $('btnRestoreLibrary').addEventListener('click', () => $('restoreLibraryFileInput').click());
  $('restoreLibraryFileInput').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (file) handleRestoreFile(file, 'library');
    e.target.value = '';
  });

  for (const id of ['modalChord', 'modalPaste', 'modalShare', 'modalSettings', 'modalTabBuilder']) {
    $(id).addEventListener('click', e => {
      if (e.target === e.currentTarget) closeModal(id);
    });
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (state.songMenuOpen) {
        closeSongMenu();
        e.preventDefault();
        return;
      }
      if (closeTopModal()) e.preventDefault();
      return;
    }

    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    // Tap Chords Undo / Redo shortcuts (Ctrl+Z / Ctrl+Y / Cmd+Shift+Z)
    if (state.view === 'editor' && state.editorMode === 'tap' && !anyModalOpen() && (e.ctrlKey || e.metaKey)) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoLastTapEdit();
        return;
      }
      if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        redoLastTapEdit();
        return;
      }
    }

    if (state.modalStack[state.modalStack.length - 1] === 'modalChord') {
      if (e.key === 'ArrowLeft' && !$('btnVoicingPrev').disabled) {
        e.preventDefault();
        state.modalVoicingIndex--;
        renderChordModalVoicing();
      } else if (e.key === 'ArrowRight' && !$('btnVoicingNext').disabled) {
        e.preventDefault();
        state.modalVoicingIndex++;
        renderChordModalVoicing();
      }
      return;
    }

    if (e.code === 'Space' && state.view === 'song' && !anyModalOpen()) {
      e.preventDefault();
      toggleAutoScroll();
    }
  });

  // Browser / Android Back navigation (Modal-first + Clean view stack)
  window.addEventListener('popstate', async e => {
    closeSongMenu();

    if (state.ignoreNextPop) {
      state.ignoreNextPop = false;
      return;
    }

    if (state.modalStack.length > 0) {
      closeTopModal({ fromPop: true });
      return;
    }

    if (state.forceLibraryOnPop) {
      state.forceLibraryOnPop = false;
      closeAllModals({ fromPop: true });
      state.sharedSong = null;
      history.replaceState({ view: 'library', source: state.activeSource }, '', window.location.pathname);
      setView('library');
      return;
    }

    if (state.historyDepth > 0) state.historyDepth--;

    if (state.openSongAfterPop) {
      const saved = state.openSongAfterPop;
      state.openSongAfterPop = null;
      closeAllModals({ fromPop: true });
      openSong(saved, false, { pushHistory: false });
      return;
    }

    if (state.view === 'editor' && isEditorDirty()) {
      pushViewHistory('editor', { editingSongId: state.editingSongId, source: state.editingOriginSource });
      const ok = await showConfirm({
        title: 'Discard Changes?',
        message: 'You have unsaved edits in this song. Leave without saving?',
        okText: 'Discard',
        danger: true,
        skipHistoryOnOk: true
      });
      if (!ok) return;
      state.editorSnapshot = '';
      history.go(-2);
      return;
    }

    closeAllModals({ fromPop: true });

    const target = e.state?.view || 'library';
    if (target === 'song' && e.state?.songId) {
      const song = getSongById(e.state.songId, e.state.source || null);
      if (song) {
        openSong(song, false, { pushHistory: false });
        return;
      }
    } else if (target === 'editor' && isSignedIn()) {
      const song = e.state?.editingSongId ? getSongById(e.state.editingSongId, e.state.source || null) : null;
      openEditor(song, { pushHistory: false });
      return;
    } else if (target === 'chords' || target === 'tuner' || target === 'metronome') {
      state.sharedSong = null;
      setView(target);
      return;
    }

    if (e.state?.source === 'personal' || e.state?.source === 'library') {
      state.activeSource = e.state.source;
    }
    state.sharedSong = null;
    setView('library');
  });

  window.addEventListener('beforeunload', e => {
    if (isEditorDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Auto-pause mic streams, auto-scroll, metronome & practice when backgrounded; flush pending sync on return
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (isTunerRunning()) stopTuner();
      if (state.scrolling || state.countdownTimer || isAudioScrollRunning()) {
        stopAutoScroll({ stopMetro: false, allowReload: false });
      }
      if (isMetronomeRunning()) {
        stopMetronome();
      }
      if (isPracticeRunning()) {
        stopPractice();
      }
      return;
    }

    if (document.visibilityState === 'visible') {
      if (applyPendingReloadIfIdle()) return;
      if (state.wakeLockHolders.size > 0) syncWakeLock();
      if (navigator.onLine) {
        state.swRegistration?.update?.().catch(() => {});
        if (state.fbReady && state.user && hasPendingCloudSync()) {
          flushPendingCloudSync();
        }
      }
    }
  });

  window.addEventListener('online', async () => {
    updateSyncPill();
    state.swRegistration?.update?.().catch(() => {});

    if (!isFullDatabaseLoaded()) {
      loadChordDatabase().then(loaded => {
        if (!loaded) return;
        if (state.view === 'song') {
          renderChordsUsedStrip(state.currentRenderedChords);
        } else if (state.view === 'chords') {
          if (state.chordsMode === 'practice') refreshPracticeView();
          else renderChordsLibrary();
        }
        if (!$('modalChord').classList.contains('hidden')) {
          openChordModal(state.modalChordName);
        }
      });
    }

    if (!state.fbReady && isFirebaseConfigured()) {
      await initFirebase();
    } else if (state.fbReady && state.user) {
      await flushPendingCloudSync();
    }
  });

  window.addEventListener('offline', updateSyncPill);
}

// ============================================================
// 15. SERVICE WORKER AUTO-UPDATE & BOOTSTRAP
// ============================================================
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    if (isSessionBusy()) {
      state.pendingAppReload = true;
      showToast('Update ready — will apply once you pause or finish');
      return;
    }
    reloading = true;
    window.location.reload();
  });

  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    state.swRegistration = reg;

    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          installing.postMessage({ type: 'SKIP_WAITING' });
        }
      });
    });

    reg.update().catch(() => {});

    setInterval(() => {
      if (navigator.onLine) reg.update().catch(() => {});
    }, 30 * 60 * 1000);
  }).catch(err => console.warn('SW registration skipped:', err));
}

async function init() {
  $('appVersionText').textContent = APP_VERSION;

  const initialParams = new URLSearchParams(window.location.search);
  const hasInitialLink = Boolean(
    initialParams.get('lib') || (initialParams.get('u') && initialParams.get('s'))
  );
  state.loadingSharedLink = hasInitialLink;

  loadLocalData();
  renderChordRootButtons();
  renderTabFretKeypad();
  initTabBuilderGrid(16);
  updateTabStackButtonUI();

  initTuner({
    onToast: showToast,
    onWakeLockChange: active => {
      if (active) {
        stopMetronome();
        stopPractice();
      }
      setWakeLockHolder('tuner', active);
      if (!active) applyPendingReloadIfIdle();
    }
  });

  initMetronome({
    onWakeLockChange: active => {
      if (active) {
        if (isTunerRunning()) stopTuner();
        if (isAudioScrollRunning()) stopAutoScroll({ allowReload: false });
        stopPractice();
      }
      setWakeLockHolder('metronome', active);
    },
    onStateChange: ({ running }) => {
      if (!running) {
        state.songBpmMetroActive = false;
        applyPendingReloadIfIdle();
      }
      syncSongBpmChipUI();
    }
  });

  initPractice({
    getLeftHanded: () => Boolean(state.prefs.leftHanded),
    onStart: () => {
      if (isTunerRunning()) stopTuner();
      if (isMetronomeRunning()) stopMetronome();
      if (isAudioScrollRunning()) stopAutoScroll({ allowReload: false });
    },
    onStateChange: ({ running }) => {
      if (!running) applyPendingReloadIfIdle();
    },
    onWakeLockChange: active => setWakeLockHolder('practice', active),
    onToast: showToast,
    onOpenChord: chordName => openChordModal(chordName)
  });

  bindEvents();
  registerServiceWorker();

  if (!hasInitialLink) {
    history.replaceState({ view: 'library', source: 'library' }, '');
  }
  setView('library', { preserveQuery: hasInitialLink });

  loadChordDatabase().then(loaded => {
    if (!loaded) return;
    if (state.view === 'song') {
      renderChordsUsedStrip(state.currentRenderedChords);
    } else if (state.view === 'chords') {
      if (state.chordsMode === 'practice') refreshPracticeView();
      else renderChordsLibrary();
    }
    if (!$('modalChord').classList.contains('hidden')) {
      const info = getChordPositions(state.modalChordName);
      state.modalPositions = info.positions;
      renderChordModalVoicing();
    }
  });

  await initFirebase();

  if (hasInitialLink) {
    const opened = await loadSharedSongFromUrl(initialParams);
    state.loadingSharedLink = false;
    if (!opened) {
      clearUrlQueryIfPresent();
      renderLibrary();
    }
  }
}

init();