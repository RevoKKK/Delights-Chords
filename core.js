import {
  transposeKey,
  getChordsWithDegreesForKey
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
  initTuner,
  stopTuner,
  isTunerRunning
} from './tuner.js';

import {
  initMetronome,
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

import { isAudioScrollRunning } from './audio-scroll.js';

import {
  APP_VERSION,
  KEY_SORT_ORDER,
  state,
  $,
  showToast,
  blurEl,
  escapeHtml,
  isEditableTarget,
  generateId,
  isSignedIn,
  isAdmin,
  canEditSong,
  hasAnyStrumming,
  hasPendingCloudSync,
  isFirebaseConfigured,
  isSettingsOpen,
  anyModalOpen,
  isMainTabView,
  clearUrlQueryIfPresent,
  normalizeSong,
  getSongSearchHaystack,
  getEffectiveSongPrefs,
  getSongById,
  getCurrentSourceList,
  getActiveSong
} from './state.js';

import {
  initCloud,
  loadLocalData,
  savePrefs,
  initFirebase,
  clearGisRetry,
  updateAuthUI,
  updateSyncPill,
  flushPendingCloudSync,
  persistSong,
  copyCurrentSongToLibrary,
  saveUserSongPrefs,
  loadSharedSongFromUrl,
  bindCloudEvents
} from './cloud.js';

import {
  initEditor,
  isEditorDirty,
  openEditor,
  undoLastTapEdit,
  redoLastTapEdit,
  initTabBuilderGrid,
  renderTabFretKeypad,
  updateTabStackButtonUI,
  bindEditorEvents
} from './editor.js';

import {
  initSongView,
  syncSongBpmChipUI,
  syncSongFavButtonUI,
  renderStrummingStrip,
  openSong,
  renderSongView,
  updateSaveViewPrefsButton,
  renderChordsUsedStrip,
  openChordModal,
  renderChordModalVoicing,
  toggleAutoScroll,
  stopAutoScroll,
  openShareModal,
  bindSongViewEvents
} from './song-view.js';

export { APP_VERSION };

let confirmResolver = null;
let confirmSkipHistoryOnOk = false;

// ============================================================
// 1. SESSION BUSY, WAKE LOCK & MODAL STACK
// ============================================================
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

function promptSignIn(message = 'Sign in to use this feature') {
  showToast(message);
  if (!isSettingsOpen()) {
    openModal('modalSettings');
  } else {
    $('authEmail')?.focus();
  }
}

// ============================================================
// 2. VIEW NAVIGATION, BOTTOM TABS & HISTORY
// ============================================================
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

// ============================================================
// 3. LIBRARY & MY SONGS RENDERING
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
// 4. CHORDS TAB (BROWSE LIBRARY & PRACTICE MODE)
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
// 5. CORE SHELL, NAVIGATION & GLOBAL EVENTS
// ============================================================
function bindShellEvents() {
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

  // Chords Tab: Browse | Practice Switcher & Library Controls
  $('chordsModeTabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-chords-mode]');
    if (!btn) return;
    blurEl(btn);
    const next = btn.dataset.chordsMode === 'practice' ? 'practice' : 'browse';
    if (next === state.chordsMode) return;
    state.chordsMode = next;
    syncChordsModeUI();
  });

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

  // Settings modal close & display preferences save
  $('btnCloseSettings').addEventListener('click', () => closeModal('modalSettings'));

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

  // Backdrop click closes modals
  for (const id of ['modalChord', 'modalPaste', 'modalShare', 'modalSettings', 'modalTabBuilder']) {
    $(id).addEventListener('click', e => {
      if (e.target === e.currentTarget) closeModal(id);
    });
  }

  // Global keyboard shortcuts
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
// 6. SERVICE WORKER AUTO-UPDATE & BOOTSTRAP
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

  // Wire modular callbacks cleanly (no circular imports)
  initCloud({
    setView,
    openSong,
    renderSongView,
    syncSongFavButtonUI,
    updateSaveViewPrefsButton,
    renderLibrary,
    updateBottomNavUI,
    updateHeaderActions,
    closeModal,
    showConfirm,
    promptSignIn,
    syncSettingsFormFromPrefs
  });

  initEditor({
    setView,
    openSong,
    pushViewHistory,
    goBack,
    openModal,
    closeModal,
    showConfirm,
    promptSignIn,
    applyPendingReloadIfIdle
  });

  initSongView({
    setView,
    navigateToMainTab,
    pushViewHistory,
    updateHeaderActions,
    openModal,
    closeModal,
    promptSignIn,
    setWakeLockHolder,
    applyPendingReloadIfIdle
  });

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

  bindShellEvents();
  bindCloudEvents();
  bindEditorEvents();
  bindSongViewEvents();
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