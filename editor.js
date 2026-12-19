import {
  transposeKey,
  shouldUseFlats,
  transposeChord,
  transposeSongContent,
  getChordsForKey,
  classifyDirective,
  renderSongHtml,
  renderInteractiveStrumEditorHtml,
  cycleStrumSlot,
  remapStrumSteps,
  parseChordToken,
  convertChordsOverLyrics,
  isTabLine,
  isBarProgressionLine
} from './parser.js';

import {
  TUNING_PRESETS,
  matchTuningPresetKey
} from './tuner.js';

import {
  VALID_STRUM_GRIDS,
  VALID_TIME_SIGS,
  EDITOR_KEY_NORMALIZE,
  TAB_STRINGS,
  state,
  $,
  showToast,
  blurEl,
  escapeHtml,
  generateId,
  isSignedIn,
  isAdmin,
  canEditSong,
  splitGraphemes,
  normalizeSong,
  getSongById
} from './state.js';

import {
  persistSong,
  removeSong,
  saveUserSongPrefs
} from './cloud.js';

let quickChipsTimer = null;

const hooks = {
  setView: () => {},
  openSong: () => {},
  pushViewHistory: () => {},
  goBack: () => {},
  openModal: () => {},
  closeModal: () => {},
  showConfirm: async () => false,
  promptSignIn: () => {},
  applyPendingReloadIfIdle: () => false
};

export function initEditor(callbacks = {}) {
  Object.assign(hooks, callbacks);
}

// ============================================================
// FORM SNAPSHOT, KEY/TUNING NORMALIZATION & STRUMMING BUILDER
// ============================================================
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

export function isEditorDirty() {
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

export function openEditor(song = null, options = {}) {
  if (!isSignedIn()) {
    hooks.promptSignIn('Sign in to add or edit songs');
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
    hooks.pushViewHistory('editor', { editingSongId: state.editingSongId, source: state.editingOriginSource });
  }
  hooks.setView('editor');
}

// ============================================================
// QUICK CHORD / BAR / NOTE PRESET CHIPS (UNIFORM NO-SPACE)
// ============================================================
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

  // All inline chips insert with uniform zero extra spaces
  const barButtons = inTap
    ? []
    : [
        '<button type="button" class="quick-chip chip-meta" data-insert="|" data-smart-bar="1" title="Insert bar divider (|)">| Bar</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="/" title="Insert beat hold slash inside a bar (e.g. |[G]/[Em][D]|)">/ Beat</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="|::|" data-caret-back="2" title="Insert universal repeat barlines (repeats 2x automatically)">|: :|</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="||" title="Insert double barline (end of section)">||</button>',
        '<button type="button" class="quick-chip chip-meta" data-insert="{c:}" data-caret-back="1" title="Insert performance note ({c:...})">Note</button>'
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

// ============================================================
// TAP-TO-PLACE CHORD MODE (WORD + SYLLABLE, UNDO/REDO)
// ============================================================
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

export function undoLastTapEdit() {
  if (!state.tapUndoStack.length) return;
  const entry = state.tapUndoStack.pop();
  state.tapRedoStack.push({ content: $('edContent').value, lineIdx: entry.lineIdx });
  if (state.tapRedoStack.length > 40) state.tapRedoStack.shift();
  updateTapHistoryUI();
  applyTapHistoryEntry(entry);
}

export function redoLastTapEdit() {
  if (!state.tapRedoStack.length) return;
  const entry = state.tapRedoStack.pop();
  state.tapUndoStack.push({ content: $('edContent').value, lineIdx: entry.lineIdx });
  if (state.tapUndoStack.length > 40) state.tapUndoStack.shift();
  updateTapHistoryUI();
  applyTapHistoryEntry(entry);
}

// ============================================================
// VISUAL GUITAR TAB BUILDER
// ============================================================
export function initTabBuilderGrid(cols = 16) {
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

export function renderTabFretKeypad() {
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

export function updateTabStackButtonUI() {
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
  hooks.openModal('modalTabBuilder');
}

// ============================================================
// EDITOR EVENT BINDINGS
// ============================================================
export function bindEditorEvents() {
  // Time Signature & Strumming Builder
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

  // Permanent Transpose (Key − / Key +)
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
  $('btnCloseTabBuilder').addEventListener('click', () => hooks.closeModal('modalTabBuilder'));
  $('btnCancelTabBuilder').addEventListener('click', () => hooks.closeModal('modalTabBuilder'));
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
    hooks.closeModal('modalTabBuilder');
    showToast('Tab inserted');
  });

  // Paste & Convert Modal
  $('btnOpenPaste').addEventListener('click', e => {
    blurEl(e.currentTarget);
    $('pasteRawInput').value = '';
    hooks.openModal('modalPaste');
  });

  $('btnClosePasteModal').addEventListener('click', () => hooks.closeModal('modalPaste'));
  $('btnCancelPaste').addEventListener('click', () => hooks.closeModal('modalPaste'));
  $('btnApplyPaste').addEventListener('click', () => {
    const raw = $('pasteRawInput').value;
    if (!raw.trim()) {
      showToast('Paste chords or lyrics first');
      return;
    }
    const converted = convertChordsOverLyrics(raw);
    const ed = $('edContent');
    clearTapHistory();
    ed.value = ed.value.trim() ? `${ed.value.trim()}\n\n${converted}` : converted;
    state.edSelStart = ed.value.length;
    state.edSelEnd = state.edSelStart;
    renderQuickChordChips();
    if (state.editorMode === 'tap') renderTapEditor();
    else if (state.editorMode === 'preview') setEditorMode('preview');
    hooks.closeModal('modalPaste');
    showToast('Converted to ChordPro');
  });

  $('btnCancelEdit').addEventListener('click', () => hooks.goBack());

  $('btnDeleteSong').addEventListener('click', async () => {
    if (!state.editingSongId || state.savingSong) return;
    const origin = state.editingOriginSource || 'personal';
    const song = getSongById(state.editingSongId, origin);
    const ok = await hooks.showConfirm({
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
      hooks.promptSignIn('Sign in to save songs');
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

      if (hooks.applyPendingReloadIfIdle()) return;

      if (existing && state.historyDepth > 0) {
        state.openSongAfterPop = saved;
        history.back();
      } else {
        history.replaceState({ view: 'song', songId: saved.id, source: targetDest }, '');
        hooks.openSong(saved, false, { pushHistory: false });
      }
    } catch (err) {
      console.error('Save song error:', err);
      showToast(`Could not save: ${err?.code || err?.message || 'Permission denied'}`);
    } finally {
      state.savingSong = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}