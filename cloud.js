import {
  APP_VERSION,
  FIREBASE_CONFIG,
  GOOGLE_CLIENT_ID,
  STORAGE_LIBRARY_KEY,
  STORAGE_SONGS_KEY,
  STORAGE_SONG_PREFS_KEY,
  STORAGE_PREFS_KEY,
  STORAGE_OWNER_KEY,
  STORAGE_OWNER_META_KEY,
  STORAGE_DIRTY_KEY,
  STORAGE_DELETED_KEY,
  STORAGE_DIRTY_PREFS_KEY,
  state,
  $,
  showToast,
  safeLocalStorageSet,
  setAuthStatus,
  clearAuthInputs,
  generateId,
  getActiveUser,
  isSignedIn,
  isAdmin,
  hasPendingCloudSync,
  isFirebaseConfigured,
  isGoogleClientConfigured,
  isSettingsOpen,
  normalizeSong,
  getEffectiveSongPrefs,
  getSongById,
  getActiveSong,
  applyFontSize,
  syncSpeedControlsUI
} from './state.js';

const hooks = {
  setView: () => {},
  openSong: () => {},
  renderSongView: () => {},
  syncSongFavButtonUI: () => {},
  updateSaveViewPrefsButton: () => {},
  renderLibrary: () => {},
  updateBottomNavUI: () => {},
  updateHeaderActions: () => {},
  closeModal: () => {},
  showConfirm: async () => false,
  promptSignIn: () => {},
  syncSettingsFormFromPrefs: () => {}
};

export function initCloud(callbacks = {}) {
  Object.assign(hooks, callbacks);
}

// ============================================================
// LOCAL STORAGE & OFFLINE CACHE HELPERS
// ============================================================
export function loadLocalData() {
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
  hooks.syncSettingsFormFromPrefs();
}

export function loadCachedUserSongs() {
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

export function clearLocalUserCache() {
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

export function saveLocalLibrary() {
  safeLocalStorageSet(STORAGE_LIBRARY_KEY, JSON.stringify(state.librarySongs));
}

export function saveLocalPersonalSongs() {
  safeLocalStorageSet(STORAGE_SONGS_KEY, JSON.stringify(state.personalSongs));
}

export function saveLocalSongPrefs() {
  safeLocalStorageSet(STORAGE_SONG_PREFS_KEY, JSON.stringify(state.songPrefs));
}

export function savePendingQueues() {
  safeLocalStorageSet(STORAGE_DIRTY_KEY, JSON.stringify(Array.from(state.dirtyIds)));
  safeLocalStorageSet(STORAGE_DELETED_KEY, JSON.stringify(Array.from(state.deletedIds)));
  safeLocalStorageSet(STORAGE_DIRTY_PREFS_KEY, JSON.stringify(Array.from(state.dirtyPrefIds)));
}

export function savePrefs() {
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

// ============================================================
// FIREBASE INIT, DIRECT GIS AUTH & BATCHED FIRESTORE SYNC
// ============================================================
async function commitBatchOps(ops) {
  if (!ops.length || !state.fbReady || !state.user || !navigator.onLine) return [];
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

export async function initFirebase() {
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
          hooks.renderLibrary();
        } else if (state.view === 'song') {
          hooks.updateHeaderActions();
          const active = getActiveSong();
          if (active) hooks.renderSongView(active, false);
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
          hooks.setView('library');
        } else if (state.view === 'song') {
          const active = getActiveSong();
          if (active && (active.source === 'library' || state.sharedSong)) {
            hooks.updateHeaderActions();
            hooks.renderSongView(active, false);
          } else {
            state.currentSongId = null;
            state.currentSongSource = null;
            hooks.setView('library');
          }
        } else if (state.view === 'library') {
          hooks.renderLibrary();
        } else {
          hooks.updateBottomNavUI();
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
      if (state.view === 'library') hooks.renderLibrary();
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
        hooks.renderLibrary();
      } else if (state.view === 'song') {
        hooks.updateHeaderActions();
        const active = getActiveSong();
        if (active) hooks.renderSongView(active, false);
      } else if (state.view === 'editor' && !nextAdmin && state.editingOriginSource === 'library') {
        state.editorSnapshot = '';
        showToast('Admin access required to edit Library songs');
        hooks.setView('library');
      }
    }
  }, err => {
    console.warn('Admin status check skipped:', err?.code || err?.message);
    state.isAdmin = false;
    updateAuthUI();
    updateSyncPill();
  });
}

export function clearGisRetry() {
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

export function renderGoogleButton() {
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
    setAuthStatus('Set GOOGLE_CLIENT_ID in state.js (your Firebase Web Client ID) to show the Google Sign-In button.');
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
    hooks.closeModal('modalSettings');
  } catch (err) {
    console.error('GIS sign-in error:', err);
    const code = err?.code || err?.message || 'Unknown error';
    setAuthStatus(`Google Sign-In failed (${code}). Check Firebase Authorized Domains and Google Cloud Authorized JavaScript Origins.`);
    showToast('Google sign-in failed');
  }
}

export function updateAdminToolsUI() {
  const admin = isAdmin();
  $('adminToolsSection').classList.toggle('hidden', !admin);
  if (admin) {
    const n = state.librarySongs.length;
    $('adminLibraryStat').textContent = `${n} song${n === 1 ? '' : 's'} currently published in Public Library`;
  }
}

export function updateAuthUI() {
  const configured = isFirebaseConfigured();
  const activeUser = getActiveUser();
  const signedIn = Boolean(activeUser);
  const admin = isAdmin();

  $('firebaseUnconfiguredNotice').classList.toggle('hidden', configured);
  $('authSignedOut').classList.toggle('hidden', !configured || signedIn);
  $('authSignedIn').classList.toggle('hidden', !configured || !signedIn);
  updateAdminToolsUI();
  hooks.updateHeaderActions();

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

export function updateSyncPill() {
  const pill = $('syncStatusPill');
  if (!pill) return;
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
    hooks.updateBottomNavUI();

    if (state.directLibrarySong && list.some(s => s.id === state.directLibrarySong.id)) {
      state.directLibrarySong = null;
    }

    if (state.view === 'library') {
      hooks.renderLibrary();
    } else if (state.view === 'song' && !state.sharedSong && state.currentSongSource === 'library' && state.currentSongId) {
      const updated = getSongById(state.currentSongId, 'library');
      if (updated) {
        const controlsChanged = applyRemoteSongControlSync(prevLibMap.get(updated.id), updated);
        hooks.renderSongView(updated, controlsChanged);
      } else {
        state.currentSongId = null;
        state.currentSongSource = null;
        state.directLibrarySong = null;
        showToast('Library song was removed');
        hooks.setView('library');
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

function clearCommittedOps(committed) {
  if (!committed.length) return;
  for (const op of committed) {
    if (op.queue === 'deleted') {
      state.deletedIds.delete(op.id);
    } else if (op.queue === 'dirty') {
      const cur = getSongById(op.id, 'personal');
      if (!cur || cur.updatedAt === op.expectedTs) {
        state.dirtyIds.delete(op.id);
      }
    } else if (op.queue === 'pref') {
      const cur = state.songPrefs[op.id];
      const stillMatches = op.expectedTs === null ? !cur : cur?.updatedAt === op.expectedTs;
      if (stillMatches) {
        state.dirtyPrefIds.delete(op.id);
      }
    }
  }
  savePendingQueues();
}

export async function flushPendingCloudSync() {
  if (state.flushingCloudSync || !state.fbReady || !state.user || !navigator.onLine || !hasPendingCloudSync()) return;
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
        expectedTs: song.updatedAt,
        type: 'set',
        ref: doc(state.db, 'users', uid, 'songs', song.id),
        data: song
      });
    }

    for (const songId of Array.from(state.dirtyPrefIds)) {
      const prefDoc = state.songPrefs[songId];
      const ref = doc(state.db, 'users', uid, 'song_prefs', songId);
      if (prefDoc && Object.keys(prefDoc).length > 0) {
        ops.push({ queue: 'pref', id: songId, expectedTs: prefDoc.updatedAt ?? null, type: 'set', ref, data: prefDoc });
      } else {
        ops.push({ queue: 'pref', id: songId, expectedTs: null, type: 'delete', ref });
      }
    }

    const committed = await commitBatchOps(ops);
    clearCommittedOps(committed);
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
          state.dirtyIds.add(localSong.id);
          mergeOps.push({
            queue: 'dirty',
            id: localSong.id,
            expectedTs: localSong.updatedAt,
            type: 'set',
            ref: doc(state.db, 'users', uid, 'songs', localSong.id),
            data: localSong
          });
        } else if (state.dirtyIds.has(localSong.id)) {
          state.dirtyIds.delete(localSong.id);
        }
      }

      savePendingQueues();
      if (mergeOps.length && navigator.onLine) {
        commitBatchOps(mergeOps).then(clearCommittedOps).catch(() => {});
      }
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
    hooks.updateBottomNavUI();

    if (!snap.metadata?.fromCache && hasPendingCloudSync()) {
      flushPendingCloudSync();
    }

    if (state.view === 'library') {
      hooks.renderLibrary();
    } else if (state.view === 'song' && !state.sharedSong && state.currentSongSource === 'personal' && state.currentSongId) {
      const updated = getSongById(state.currentSongId, 'personal');
      if (updated) {
        const controlsChanged = applyRemoteSongControlSync(prevPersonalMap.get(updated.id), updated);
        hooks.renderSongView(updated, controlsChanged);
      } else {
        state.currentSongId = null;
        state.currentSongSource = null;
        showToast('Song was deleted on another device');
        hooks.setView('library');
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
            mergeOps.push({ queue: 'pref', id: songId, expectedTs: localPref.updatedAt ?? null, type: 'set', ref, data: localPref });
          } else {
            mergeOps.push({ queue: 'pref', id: songId, expectedTs: null, type: 'delete', ref });
          }
        }
      } else if (firstSnap) {
        state.dirtyPrefIds.delete(songId);
      }
    }

    if (firstSnap) {
      firstSnap = false;
      savePendingQueues();
      if (mergeOps.length && navigator.onLine) {
        commitBatchOps(mergeOps).then(clearCommittedOps).catch(() => {});
      }
    }

    const active = state.view === 'song' && !state.sharedSong ? getActiveSong() : null;
    const prevEff = active ? getEffectiveSongPrefs(active, prevPrefs) : null;

    state.songPrefs = nextPrefs;
    saveLocalSongPrefs();

    if (!snap.metadata?.fromCache && hasPendingCloudSync()) {
      flushPendingCloudSync();
    }

    if (state.view === 'library') {
      hooks.renderLibrary();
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
        hooks.renderSongView(active, true);
      } else {
        if (speedAffected) syncSpeedControlsUI();
        hooks.syncSongFavButtonUI(active);
        hooks.updateSaveViewPrefsButton(active);
      }
    }
  }, err => {
    console.warn('Prefs sync error:', err);
  });
}

// ============================================================
// SONG PERSISTENCE, PREFS & SHARED LINKS
// ============================================================
export async function persistSong(song, targetSource = 'personal') {
  if (!isSignedIn()) {
    hooks.promptSignIn('Sign in to save songs');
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
    if (!state.fbReady || !state.user || !navigator.onLine) {
      throw new Error('Online connection required to update Library');
    }
    const { doc, setDoc } = state.fb.fsMod;
    await setDoc(doc(state.db, 'library_songs', clean.id), clean);

    const idx = state.librarySongs.findIndex(s => s.id === clean.id);
    if (idx >= 0) state.librarySongs[idx] = clean;
    else state.librarySongs.unshift(clean);
    saveLocalLibrary();
    updateAdminToolsUI();
    hooks.updateBottomNavUI();
    return clean;
  }

  const idx = state.personalSongs.findIndex(s => s.id === clean.id);
  if (idx >= 0) state.personalSongs[idx] = clean;
  else state.personalSongs.unshift(clean);

  state.dirtyIds.add(clean.id);
  state.deletedIds.delete(clean.id);
  saveLocalPersonalSongs();
  savePendingQueues();
  hooks.updateBottomNavUI();

  if (state.fbReady && state.user && navigator.onLine) {
    const { doc, setDoc } = state.fb.fsMod;
    setDoc(doc(state.db, 'users', state.user.uid, 'songs', clean.id), clean)
      .then(() => {
        const cur = getSongById(clean.id, 'personal');
        if (cur && cur.updatedAt === clean.updatedAt) {
          state.dirtyIds.delete(clean.id);
          savePendingQueues();
        }
      })
      .catch(e => {
        console.warn('Queued personal cloud save:', e);
      });
  }
  return clean;
}

export async function persistLibraryDefaultSpeed(song, scrollSpeed) {
  if (!isAdmin() || song.source !== 'library') return false;
  if (!state.fbReady || !state.user || !navigator.onLine) {
    throw new Error('Online connection required to update Library default');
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

export async function removeSong(songId, source = 'personal') {
  if (!isSignedIn()) return;

  if (source === 'library') {
    if (!isAdmin()) return;
    if (!state.fbReady || !state.user || !navigator.onLine) {
      throw new Error('Online connection required to delete from Library');
    }
    const { doc, deleteDoc } = state.fb.fsMod;
    await deleteDoc(doc(state.db, 'library_songs', songId));

    state.librarySongs = state.librarySongs.filter(s => s.id !== songId);
    saveLocalLibrary();
    if (state.songPrefs[songId]) {
      await saveUserSongPrefs(songId, {}, ['transposeOffset', 'capo', 'scrollSpeed', 'favorite']);
    }
    updateAdminToolsUI();
    hooks.updateBottomNavUI();
    return;
  }

  state.personalSongs = state.personalSongs.filter(s => s.id !== songId);
  state.dirtyIds.delete(songId);
  state.deletedIds.add(songId);
  saveLocalPersonalSongs();
  savePendingQueues();
  hooks.updateBottomNavUI();

  if (state.fbReady && state.user && navigator.onLine) {
    const { doc, deleteDoc } = state.fb.fsMod;
    deleteDoc(doc(state.db, 'users', state.user.uid, 'songs', songId))
      .then(() => {
        if (state.deletedIds.has(songId)) {
          state.deletedIds.delete(songId);
          savePendingQueues();
        }
      })
      .catch(e => {
        console.warn('Queued personal cloud delete:', e);
      });
  }

  if (state.songPrefs[songId]) {
    await saveUserSongPrefs(songId, {}, ['transposeOffset', 'capo', 'scrollSpeed', 'favorite']);
  }
}

export async function copyCurrentSongToLibrary() {
  if (state.savingSong) return;
  const song = getActiveSong();
  if (!song || !isAdmin() || state.sharedSong || song.source !== 'personal') return;

  const ok = await hooks.showConfirm({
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

export async function saveUserSongPrefs(songId, patch, removeKeys = []) {
  if (!isSignedIn()) {
    hooks.promptSignIn('Sign in to save your preferences');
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

  if (state.fbReady && state.user && navigator.onLine) {
    const { doc, setDoc, deleteDoc } = state.fb.fsMod;
    const ref = doc(state.db, 'users', state.user.uid, 'song_prefs', songId);
    const expectedTs = hasRemainingData ? next.updatedAt : null;
    const op = hasRemainingData ? setDoc(ref, next) : deleteDoc(ref);
    op.then(() => {
      const cur = state.songPrefs[songId];
      const stillMatches = expectedTs === null ? !cur : cur?.updatedAt === expectedTs;
      if (stillMatches) {
        state.dirtyPrefIds.delete(songId);
        savePendingQueues();
      }
    }).catch(e => {
      console.warn('Queued prefs save:', e);
    });
  }
  return true;
}

export async function loadSharedSongFromUrl(params = new URLSearchParams(window.location.search)) {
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
    hooks.openSong(song, false, { pushHistory: false });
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
    hooks.openSong(song, true, { pushHistory: false });
    return true;
  } catch (err) {
    console.warn('Shared song load error:', err);
    showToast('Unable to open shared song');
    return false;
  }
}

// ============================================================
// BACKUP & BATCHED RESTORE (PERSONAL & ADMIN LIBRARY)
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

export function exportBackupJson(source = 'personal') {
  if (!isSignedIn()) {
    hooks.promptSignIn('Sign in to download your backup');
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

export async function handleRestoreFile(file, targetSource = 'personal') {
  if (!isSignedIn()) {
    hooks.promptSignIn('Sign in to restore a backup');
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
    const ok = await hooks.showConfirm({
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
      if (!state.fbReady || !state.user || !navigator.onLine) {
        showToast('Online connection required to restore to Library');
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

      if (state.fbReady && state.user && navigator.onLine) {
        const { doc } = state.fb.fsMod;
        const uid = state.user.uid;
        const ops = restoredList.map(s => ({
          queue: 'dirty',
          id: s.id,
          expectedTs: s.updatedAt,
          type: 'set',
          ref: doc(state.db, 'users', uid, 'songs', s.id),
          data: s
        }));
        commitBatchOps(ops).then(clearCommittedOps).catch(() => {});
      }
    }

    state.activeSource = targetSource;
    hooks.setView('library');
    showToast(`Restored ${restoredList.length} song${restoredList.length === 1 ? '' : 's'} to ${label}`);
    hooks.closeModal('modalSettings');
  } catch (err) {
    console.error('Restore error:', err);
    showToast('Could not restore backup file');
  }
}

// ============================================================
// AUTH & BACKUP EVENT BINDINGS
// ============================================================
export function bindCloudEvents() {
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
      hooks.closeModal('modalSettings');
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
      hooks.closeModal('modalSettings');
    } catch (err) {
      setAuthStatus(`Sign up failed: ${err.code || err.message}`);
    }
  });

  $('btnSignOut').addEventListener('click', async () => {
    const pendingCount = state.dirtyIds.size + state.deletedIds.size + state.dirtyPrefIds.size;
    if (pendingCount > 0) {
      const ok = await hooks.showConfirm({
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
      if (state.view === 'library') hooks.renderLibrary();
      else hooks.updateBottomNavUI();
    }
    showToast('Signed out');
  });

  // Personal Backup
  $('btnExportJson').addEventListener('click', () => exportBackupJson('personal'));
  $('btnRestoreJson').addEventListener('click', () => {
    if (!isSignedIn()) {
      hooks.promptSignIn('Sign in to restore a backup');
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
}