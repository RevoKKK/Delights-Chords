import { extractPlainLyrics } from './parser.js';

export const APP_VERSION = 'v1.0.1';

// ============================================================
// FIREBASE & GOOGLE IDENTITY CONFIG
// ============================================================
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyA6roWDHdfjdaeoEE2MZQvZ_TQLHnl-v_8",
  authDomain: "delights-chords.firebaseapp.com",
  projectId: "delights-chords",
  storageBucket: "delights-chords.firebasestorage.app",
  messagingSenderId: "842865109891",
  appId: "1:842865109891:web:6f43421eaed79fe316a4b6"
};

// Web Client ID from Firebase Auth -> Sign-in method -> Google -> Web SDK configuration
export const GOOGLE_CLIENT_ID = '842865109891-rndlbk6icdjj1bi3gdcqpor394ou811s.apps.googleusercontent.com';

export const STORAGE_LIBRARY_KEY = 'delights_chords_library_v1';
export const STORAGE_SONGS_KEY = 'delights_chords_songs_v1';
export const STORAGE_SONG_PREFS_KEY = 'delights_chords_song_prefs_v1';
export const STORAGE_PREFS_KEY = 'delights_chords_prefs_v3';
export const STORAGE_OWNER_KEY = 'delights_chords_owner_v1';
export const STORAGE_OWNER_META_KEY = 'delights_chords_owner_meta_v1';
export const STORAGE_DIRTY_KEY = 'delights_chords_dirty_v1';
export const STORAGE_DELETED_KEY = 'delights_chords_deleted_v1';
export const STORAGE_DIRTY_PREFS_KEY = 'delights_chords_dirty_prefs_v1';

export const VALID_STRUM_GRIDS = new Set(['auto', '8th', '16th', '3/4', '6/8']);
export const VALID_TIME_SIGS = new Set(['4/4', '3/4', '6/8', '2/4']);
export const EASY_OPEN_KEYS = new Set(['G', 'C', 'D', 'A', 'E', 'Am', 'Em', 'Dm']);

export const EDITOR_KEY_NORMALIZE = {
  'D#': 'Eb', 'G#': 'Ab', 'A#': 'Bb',
  'Dbm': 'C#m', 'Gbm': 'F#m', 'A#m': 'Bbm', 'Abm': 'G#m',
  'Cb': 'B', 'Fb': 'E', 'B#': 'C', 'E#': 'F'
};

export const KEY_SORT_ORDER = [
  'C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B',
  'Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'D#m', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Abm'
];

export const TAB_STRINGS = ['e', 'B', 'G', 'D', 'A', 'E'];

// WeakMap cache so search never re-runs extractPlainLyrics regex on every keystroke
const songSearchCache = new WeakMap();

// ============================================================
// SHARED APPLICATION STATE
// ============================================================
export const state = {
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

// ============================================================
// DOM HELPERS, ROLE CHECKS & NORMALIZATION
// ============================================================
export const $ = id => document.getElementById(id);

let toastTimer = null;
let lastQuotaWarnTs = 0;

export function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

export function blurEl(el) {
  if (el && typeof el.blur === 'function') {
    el.blur();
  }
}

export function safeLocalStorageSet(key, value) {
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

export function setAuthStatus(msg = '') {
  const box = $('authStatusBox');
  if (!box) return;
  if (!msg) {
    box.textContent = '';
    box.classList.add('hidden');
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

export function clearAuthInputs() {
  if ($('authEmail')) $('authEmail').value = '';
  if ($('authPassword')) $('authPassword').value = '';
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isEditableTarget(target) {
  const el = target instanceof Element ? target : target?.parentElement;
  if (!el) return false;
  return Boolean(
    el.closest('textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="range"]):not([type="button"]):not([type="submit"])')
  );
}

export function generateId() {
  if (crypto?.randomUUID) return crypto.randomUUID().slice(0, 12);
  return 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function getActiveUser() {
  return state.user || state.offlineUser;
}

export function isSignedIn() {
  return Boolean(getActiveUser());
}

export function isAdmin() {
  return Boolean(state.user && state.isAdmin);
}

export function canEditSong(song) {
  if (!song || !isSignedIn() || state.sharedSong) return false;
  if (song.source === 'library') return isAdmin();
  return true;
}

export function hasAnyStrumming(song) {
  return Boolean(song && (String(song.strumming || '').trim() || String(song.strummingHalf || '').trim()));
}

export function hasPendingCloudSync() {
  return state.dirtyIds.size > 0 || state.deletedIds.size > 0 || state.dirtyPrefIds.size > 0;
}

export function isFirebaseConfigured() {
  return Boolean(
    FIREBASE_CONFIG.apiKey &&
    !FIREBASE_CONFIG.apiKey.startsWith('YOUR_') &&
    FIREBASE_CONFIG.projectId &&
    !FIREBASE_CONFIG.projectId.startsWith('YOUR_')
  );
}

export function isGoogleClientConfigured() {
  return Boolean(
    GOOGLE_CLIENT_ID &&
    !GOOGLE_CLIENT_ID.startsWith('YOUR_') &&
    GOOGLE_CLIENT_ID.includes('.apps.googleusercontent.com')
  );
}

export function isSettingsOpen() {
  return !$('modalSettings')?.classList.contains('hidden');
}

export function anyModalOpen() {
  return state.modalStack.length > 0;
}

export function isMainTabView(viewName = state.view) {
  return viewName === 'library' || viewName === 'chords' || viewName === 'tuner' || viewName === 'metronome';
}

export function splitGraphemes(str) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(str), s => s.segment);
  }
  return Array.from(str);
}

export function clearUrlQueryIfPresent() {
  if (window.location.search) {
    history.replaceState({ view: state.view }, '', window.location.pathname);
  }
}

export function normalizeSong(raw = {}, fallbackSource = 'personal') {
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

export function getSongSearchHaystack(song) {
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

export function getEffectiveSongPrefs(song, prefsMap = state.songPrefs) {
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

export function hasSavedPersonalOverride(songId) {
  if (!isSignedIn()) return false;
  const p = state.songPrefs[songId];
  if (!p) return false;
  return p.transposeOffset !== undefined || p.capo !== undefined || p.scrollSpeed !== undefined;
}

export function getSongById(id, source = null) {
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

export function getCurrentSourceList() {
  if (state.activeSource === 'personal') {
    return isSignedIn() ? state.personalSongs : [];
  }
  return state.librarySongs;
}

export function getActiveSong() {
  return state.sharedSong || getSongById(state.currentSongId, state.currentSongSource);
}

export function applyFontSize() {
  const num = Number(state.prefs.fontSize);
  const clamped = Math.max(12, Math.min(28, Number.isFinite(num) ? num : 17));
  state.prefs.fontSize = clamped;
  document.documentElement.style.setProperty('--sheet-font-size', `${clamped}px`);
  if ($('fontSizeVal')) $('fontSizeVal').textContent = String(clamped);
}

export function syncSpeedControlsUI() {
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