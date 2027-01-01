/*
 * SudokuMaster - 游戏界面与交互控制器
 */
(function (global) {
    'use strict';

    const STORAGE = {
        prefs: 'sudoku.prefs.v1',
        best: 'sudoku.best.v1',
        sound: 'sudoku.sound.v1',
        theme: 'sudoku.theme.v1',
        records: 'sudoku.records.v1'
    };

    const MAX_RECORDS = 100;
    const MAX_EVENTS = 200;
    const RECORD_STATUS = {
        playing: '进行中',
        won: '通关',
        lost: '失败',
        restarted: '重来',
        abandoned: '已切换'
    };
    const MAX_MISTAKES = 3;
    const MAX_HINTS = 3;
    const NOTE_COLS = { 4: 2, 6: 3, 9: 3, 12: 4, 16: 4 };
    const NUM_COLS = { 4: 2, 6: 3, 9: 3, 12: 4, 16: 4 };
    const DIFF_LABELS = { easy: '简单', medium: '中等', hard: '困难' };

    function readStore(key, fallback) {
        try {
            const raw = global.localStorage.getItem(key);
            if (raw === null) return fallback;
            return JSON.parse(raw);
        } catch (err) {
            return fallback;
        }
    }

    function writeStore(key, value) {
        try {
            global.localStorage.setItem(key, JSON.stringify(value));
        } catch (err) {
            /* 隐私模式或存储受限时静默忽略，不影响游戏 */
        }
    }

    function formatTime(sec) {
        const s = Math.max(0, Math.floor(sec));
        const m = Math.floor(s / 60);
        return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }

    class SudokuUI {
        constructor(game, options = {}) {
            this.game = game;
            this.type = game.type;
            this.difficulty = game.difficulty;
            this.size = game.size;

            this.prefs = Object.assign({ type: 'standard', difficulty: 'medium' }, readStore(STORAGE.prefs, {}));
            if (!SudokuGame.TYPES[this.prefs.type]) this.prefs.type = 'standard';
            if (!DIFF_LABELS[this.prefs.difficulty]) this.prefs.difficulty = 'medium';

            const savedBest = readStore(STORAGE.best, {});
            this.bestTimes = savedBest && typeof savedBest === 'object' ? savedBest : {};

            this.status = 'playing';
            this.selected = null;
            this.notesMode = false;
            this.maxMistakes = MAX_MISTAKES;
            this.maxHints = MAX_HINTS;
            this.mistakes = 0;
            this.hintsLeft = MAX_HINTS;
            this.values = [];
            this.notes = [];
            this.hintCells = new Set();
            this.undoStack = [];
            this.cellEls = [];
            this.numBtns = [];
            this.timerId = null;
            this.startTs = 0;
            this.elapsedSec = 0;
            this.modalOpen = false;
            this.modalDismissible = false;
            this.confirmCallback = null;
            this.toastTimer = null;
            this.wrongTimer = null;
            this.activeGameToken = 0;

            const savedRecords = readStore(STORAGE.records, []);
            this.records = Array.isArray(savedRecords) ? savedRecords : [];
            this.currentRecord = null;
            this.recordsOpen = false;

            this.cacheDom();
            this.initTheme();
            this.initSound(options.audio);
            this.bindEvents();

            // 按用户上次选择的玩法与难度生成首局
            const wantType = this.prefs.type;
            const wantDiff = this.prefs.difficulty;
            if (game.type !== wantType || game.difficulty !== wantDiff) {
                this.game = new SudokuGame(wantType, wantDiff);
            }
            this.applyNewGame(this.game, { silent: true });
        }

        /* ================= 初始化 ================= */

        cacheDom() {
            const $ = (id) => document.getElementById(id);
            this.el = {
                gameType: $('gameType'),
                difficulty: $('difficulty'),
                newGame: $('newGame'),
                time: $('time'),
                mistakes: $('mistakes'),
                hints: $('hints'),
                hintCount: $('hintCount'),
                bestTime: $('bestTime'),
                grid: $('sudokuGrid'),
                boardWrap: $('boardWrap'),
                boardBanner: $('boardBanner'),
                bannerText: $('bannerText'),
                bannerRetry: $('bannerRetry'),
                info: $('selectionInfo'),
                numpad: $('numpad'),
                notes: $('notes'),
                undo: $('undo'),
                erase: $('erase'),
                hint: $('hint'),
                reset: $('reset'),
                toast: $('toast'),
                modal: $('modal'),
                modalBackdrop: document.querySelector('#modal .modal-backdrop'),
                modalBadge: $('modalBadge'),
                modalTitle: $('modalTitle'),
                modalText: $('modalText'),
                modalStats: $('modalStats'),
                modalActions: $('modalActions'),
                soundPanel: $('soundPanel'),
                soundToggle: $('soundToggle'),
                volume: $('volume'),
                themeToggle: $('themeToggle'),
                recordsBtn: $('recordsBtn'),
                recordsModal: $('recordsModal'),
                recordsClose: $('recordsClose'),
                recordsClear: $('recordsClear'),
                recordsList: $('recordsList'),
                recordsSummary: $('recordsSummary')
            };
        }

        initTheme() {
            let theme = null;
            try {
                theme = global.localStorage.getItem(STORAGE.theme);
            } catch (err) {
                theme = null;
            }
            if (theme !== 'light' && theme !== 'dark') {
                theme = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
            }
            this.setTheme(theme, false);
        }

        setTheme(theme, persist = true) {
            this.theme = theme;
            document.documentElement.setAttribute('data-theme', theme);
            const meta = document.querySelector('meta[name="theme-color"]');
            if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b1120' : '#f3f0e8');
            if (persist) {
                try {
                    global.localStorage.setItem(STORAGE.theme, theme);
                } catch (err) { /* ignore */ }
            }
            try {
                if (global.AndroidHost && typeof global.AndroidHost.setTheme === 'function') {
                    global.AndroidHost.setTheme(theme);
                }
            } catch (err) { /* 非 Android 外壳环境忽略 */ }
        }

        initSound(audioEngine) {
            const app = global.SudokuMasterApp || {};
            const saved = Object.assign({ enabled: true, volume: 0.55 }, readStore(STORAGE.sound, {}));
            this.audioPref = saved.enabled !== false;
            this.audioVolume = Math.max(0, Math.min(1, Number(saved.volume)));
            if (Number.isNaN(this.audioVolume)) this.audioVolume = 0.55;
            this.audio = audioEngine || (global.MusicEngine ? new global.MusicEngine({ volume: this.audioVolume }) : null);
            this.audioStarted = false;
            if (this.audio) {
                this.audio.setVolume(this.audioVolume);
                if (this.audioPref) this.audio.enabled = true;
            }
            this.el.volume.value = String(Math.round(this.audioVolume * 100));
            this.updateSoundUI();

            // 浏览器要求音频必须由用户手势启动：首次点击或按键时自动解锁
            this._unlockAudio = () => this.tryUnlockAudio();
            global.addEventListener('pointerdown', this._unlockAudio, { passive: true });
            global.addEventListener('keydown', this._unlockAudio);
            void app;
        }

        tryUnlockAudio() {
            if (!this.audioPref || this.audioStarted || !this.audio) return;
            this.audio.setVolume(this.audioVolume);
            this.audio.enable().then((ok) => {
                if (ok) {
                    this.audioStarted = true;
                    this.audio.setVolume(this.audioVolume);
                    this.audio.setGameState(this.progress(), this.maxMistakes - this.mistakes);
                    this.removeAudioUnlock();
                }
                this.updateSoundUI();
            }).catch(() => {});
        }

        removeAudioUnlock() {
            global.removeEventListener('pointerdown', this._unlockAudio);
            global.removeEventListener('keydown', this._unlockAudio);
        }

        updateSoundUI() {
            const { soundPanel, soundToggle, volume } = this.el;
            soundPanel.classList.toggle('on', this.audioPref);
            soundToggle.setAttribute('aria-checked', String(this.audioPref));
            volume.disabled = !this.audioPref;
            volume.setAttribute('aria-valuetext', Math.round(this.audioVolume * 100) + '%');
        }

        bindEvents() {
            const el = this.el;

            el.gameType.value = this.prefs.type;
            el.difficulty.value = this.prefs.difficulty;

            el.gameType.addEventListener('change', (e) => {
                const type = e.target.value;
                if (!SudokuGame.TYPES[type] || type === this.type) return;
                this.prefs.type = type;
                writeStore(STORAGE.prefs, this.prefs);
                this.startNewGame();
            });

            el.difficulty.addEventListener('change', (e) => {
                const diff = e.target.value;
                if (!DIFF_LABELS[diff] || diff === this.difficulty) return;
                this.prefs.difficulty = diff;
                writeStore(STORAGE.prefs, this.prefs);
                this.startNewGame();
            });

            el.newGame.addEventListener('click', () => this.startNewGame());
            el.reset.addEventListener('click', () => this.requestReset());
            el.hint.addEventListener('click', () => this.handleHint());
            el.erase.addEventListener('click', () => this.handleErase());
            el.undo.addEventListener('click', () => this.undo());
            el.notes.addEventListener('click', () => this.toggleNotes());
            el.bannerRetry.addEventListener('click', () => this.startNewGame());

            el.grid.addEventListener('click', (e) => {
                const cellEl = e.target.closest('.cell');
                if (!cellEl || !el.grid.contains(cellEl)) return;
                this.select(Number(cellEl.dataset.r), Number(cellEl.dataset.c));
            });

            el.numpad.addEventListener('click', (e) => {
                const btn = e.target.closest('.num-key');
                if (!btn) return;
                this.flashKey(btn);
                this.handleNumber(Number(btn.dataset.num));
            });

            el.soundToggle.addEventListener('click', () => this.toggleSound());
            el.volume.addEventListener('input', (e) => {
                const v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
                this.audioVolume = v;
                if (this.audio) this.audio.setVolume(v);
                this.persistSound();
                this.updateSoundUI();
            });
            el.themeToggle.addEventListener('click', () => {
                this.setTheme(this.theme === 'dark' ? 'light' : 'dark');
            });

            el.modalActions.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-act]');
                if (!btn) return;
                this.handleModalAction(btn.dataset.act);
            });
            el.modalBackdrop.addEventListener('click', () => {
                if (this.modalOpen && this.modalDismissible) this.handleModalAction('cancel');
            });

            el.recordsBtn.addEventListener('click', () => this.openRecords());
            el.recordsClose.addEventListener('click', () => this.closeRecords());
            el.recordsModal.querySelector('[data-records-close]').addEventListener('click', () => this.closeRecords());
            el.recordsClear.addEventListener('click', () => this.requestClearRecords());

            document.addEventListener('keydown', (e) => this.onKeyDown(e));
            document.addEventListener('visibilitychange', () => {
                if (this.audio) this.audio.setActive(!document.hidden);
                if (document.hidden) this.syncRecordTime();
            });
            global.addEventListener('beforeunload', () => this.syncRecordTime());
        }

        persistSound() {
            writeStore(STORAGE.sound, { enabled: this.audioPref, volume: this.audioVolume });
        }

        toggleSound() {
            const want = !this.audioPref;
            if (want && this.audio && !this.audio.supported) {
                this.toast('当前环境不支持音频播放', 'error');
                return;
            }
            this.audioPref = want;
            this.persistSound();
            if (this.audio) {
                if (want) {
                    this.audio.setVolume(this.audioVolume);
                    this.audio.enable().then((ok) => {
                        this.audioStarted = ok;
                        if (ok) {
                            this.removeAudioUnlock();
                            this.audio.setGameState(this.progress(), this.maxMistakes - this.mistakes);
                        } else {
                            this.toast('音频未能启动，请再点一次开关', 'error');
                        }
                        this.updateSoundUI();
                    });
                } else {
                    this.audio.disable();
                    this.audioStarted = false;
                }
            }
            this.updateSoundUI();
            this.toast(want ? '背景音乐已开启' : '背景音乐已关闭');
        }

        /* ================= 新局 / 重置 ================= */

        applyNewGame(game, opts = {}) {
            this.activeGameToken++;
            this.game = game;
            this.type = game.type;
            this.difficulty = game.difficulty;
            this.size = game.size;
            const n = this.size;

            this.values = game.puzzle.map((row) => row.slice());
            this.notes = Array.from({ length: n }, () => Array.from({ length: n }, () => new Set()));
            this.hintCells = new Set();
            this.undoStack = [];
            this.selected = null;
            this.notesMode = false;
            this.mistakes = 0;
            this.hintsLeft = MAX_HINTS;
            this.status = 'playing';
            this.elapsedSec = 0;

            let clues = 0;
            for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (game.puzzle[r][c]) clues++;
            this.clueCount = clues;
            this.emptyCount = Math.max(1, n * n - clues);

            this.el.gameType.value = this.prefs.type;
            this.el.difficulty.value = this.prefs.difficulty;

            this.closeModal(true);
            this.hideBanner();
            this.el.boardWrap.classList.remove('is-ended');

            this.buildGrid();
            this.buildNumpad();
            this.renderAllCells();
            this.updateHUD();
            this.applyHighlights();
            this.updateNotesUI();
            this.updateSelectionInfo();
            this.updateNumpad();
            if (this.audio) this.audio.setGameState(0, this.maxMistakes);
            this.startTimer();
            this.startRecord('开始游戏');

            if (!opts.silent && this.audio) this.audio.onNewGame();
        }

        startNewGame() {
            this.closeModal(true);
            this.finishRecord('切换新局', 'abandoned');
            const game = new SudokuGame(this.prefs.type, this.prefs.difficulty);
            this.applyNewGame(game);
        }

        requestReset() {
            if (this.status === 'won') {
                // 已解开的题目没有重来的意义，直接开新局
                this.startNewGame();
                return;
            }
            if (this.status === 'lost') {
                // 机会用完时保留同一道题，给玩家一次重新证明自己的机会
                this.restartPuzzle();
                return;
            }
            if (!this.hasProgress()) {
                this.restartPuzzle();
                return;
            }
            this.showConfirm({
                title: '重来本局？',
                text: '将清空本局所有填写与笔记，恢复 3 次机会与 3 次提示，并重新计时；题目保持不变。',
                okLabel: '重来本局',
                onOk: () => this.restartPuzzle()
            });
        }

        hasProgress() {
            for (let r = 0; r < this.size; r++) {
                for (let c = 0; c < this.size; c++) {
                    if (this.game.puzzle[r][c] === 0) {
                        if (this.values[r][c] !== 0 || this.notes[r][c].size > 0) return true;
                    }
                }
            }
            return false;
        }

        restartPuzzle() {
            this.activeGameToken++;
            this.finishRecord('重来本局', 'restarted');
            this.closeModal(true);
            this.hideBanner();
            this.el.boardWrap.classList.remove('is-ended');
            this.values = this.game.puzzle.map((row) => row.slice());
            this.notes = Array.from({ length: this.size }, () => Array.from({ length: this.size }, () => new Set()));
            this.hintCells = new Set();
            this.undoStack = [];
            this.selected = null;
            this.notesMode = false;
            this.mistakes = 0;
            this.hintsLeft = MAX_HINTS;
            this.status = 'playing';
            this.elapsedSec = 0;
            if (this.wrongTimer) clearTimeout(this.wrongTimer);

            this.renderAllCells();
            this.updateHUD();
            this.applyHighlights();
            this.updateNotesUI();
            this.updateSelectionInfo();
            this.updateNumpad();
            if (this.audio) {
                this.audio.setGameState(0, this.maxMistakes);
                this.audio.onReset();
            }
            this.startTimer();
            this.startRecord('重来本局后开始');
            this.toast('已重来本局，题目不变', 'info');
        }

        /* ================= 棋盘渲染 ================= */

        isGiven(row, col) {
            return this.game.puzzle[row][col] !== 0;
        }

        symbol(v) {
            return v ? SudokuGame.symbolFor(v) : '';
        }

        buildGrid() {
            const n = this.size;
            const grid = this.el.grid;
            grid.style.setProperty('--size', String(n));
            grid.textContent = '';
            grid.setAttribute('aria-rowcount', String(n));
            grid.setAttribute('aria-colcount', String(n));
            const frag = document.createDocumentFragment();
            this.cellEls = Array.from({ length: n }, () => new Array(n).fill(null));
            const noteCols = NOTE_COLS[n] || 3;
            const boxRows = this.game.boxRows;
            const boxCols = this.game.boxCols;

            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const cell = document.createElement('div');
                    cell.className = 'cell';
                    cell.dataset.r = String(r);
                    cell.dataset.c = String(c);
                    cell.setAttribute('role', 'gridcell');
                    cell.style.setProperty('--note-cols', String(noteCols));
                    if (c === n - 1) cell.classList.add('edge-r');
                    else if ((c + 1) % boxCols === 0) cell.classList.add('br');
                    if (r === n - 1) cell.classList.add('edge-b');
                    else if ((r + 1) % boxRows === 0) cell.classList.add('bb');

                    const val = document.createElement('span');
                    val.className = 'val';
                    const notes = document.createElement('span');
                    notes.className = 'notes';
                    cell.appendChild(val);
                    cell.appendChild(notes);
                    this.cellEls[r][c] = { el: cell, val, notes };
                    frag.appendChild(cell);
                }
            }
            grid.appendChild(frag);
        }

        buildNumpad() {
            const n = this.size;
            const pad = this.el.numpad;
            pad.textContent = '';
            pad.style.setProperty('--num-cols', String(NUM_COLS[n] || 3));
            this.numBtns = [];
            const frag = document.createDocumentFragment();
            for (let num = 1; num <= n; num++) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'num-key';
                btn.dataset.num = String(num);
                btn.setAttribute('aria-label', `填入 ${this.symbol(num)}`);
                const label = document.createElement('span');
                label.className = 'key-label';
                label.textContent = this.symbol(num);
                btn.appendChild(label);
                this.numBtns[num] = btn;
                frag.appendChild(btn);
            }
            pad.appendChild(frag);
        }

        renderCell(r, c) {
            const n = this.size;
            const ref = this.cellEls[r][c];
            if (!ref) return;
            const v = this.values[r][c];
            const given = this.isGiven(r, c);
            const hinted = this.hintCells.has(r + ',' + c);
            const el = ref.el;

            el.classList.toggle('given', given);
            el.classList.toggle('user', !given && v !== 0 && !hinted);
            el.classList.toggle('hinted', !given && v !== 0 && hinted);
            el.classList.toggle('filled', v !== 0);

            const text = v ? this.symbol(v) : '';
            if (ref.val.textContent !== text) ref.val.textContent = text;

            const notes = this.notes[r][c];
            if (v === 0 && notes && notes.size > 0) {
                const cols = NOTE_COLS[n] || 3;
                let key = '';
                const frag = document.createDocumentFragment();
                const sorted = Array.from(notes).sort((a, b) => a - b);
                for (let i = 0; i < sorted.length; i++) {
                    const num = sorted[i];
                    key += num + ',';
                    const span = document.createElement('span');
                    span.className = 'note';
                    span.textContent = this.symbol(num);
                    span.style.gridRow = String(Math.floor((num - 1) / cols) + 1);
                    span.style.gridColumn = String(((num - 1) % cols) + 1);
                    frag.appendChild(span);
                }
                if (ref.notes.dataset.key !== key) {
                    ref.notes.dataset.key = key;
                    ref.notes.textContent = '';
                    ref.notes.appendChild(frag);
                }
            } else if (ref.notes.dataset.key) {
                ref.notes.dataset.key = '';
                ref.notes.textContent = '';
            }

            el.setAttribute('aria-label', `第 ${r + 1} 行，第 ${c + 1} 列，${v ? (given ? '题目数字 ' : '已填 ') + this.symbol(v) : '空格'}`);
            el.setAttribute('aria-selected', this.selected && this.selected.row === r && this.selected.col === c ? 'true' : 'false');
        }

        renderAllCells() {
            for (let r = 0; r < this.size; r++) {
                for (let c = 0; c < this.size; c++) this.renderCell(r, c);
            }
        }

        select(r, c) {
            if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || r >= this.size || c >= this.size) return;
            this.selected = { row: r, col: c };
            this.applyHighlights();
            this.updateNumpad();
            this.updateSelectionInfo();
        }

        applyHighlights() {
            const n = this.size;
            const sel = this.selected;
            const boxRows = this.game.boxRows;
            const boxCols = this.game.boxCols;
            const selBoxR = sel ? Math.floor(sel.row / boxRows) : -1;
            const selBoxC = sel ? Math.floor(sel.col / boxCols) : -1;
            const selVal = sel ? this.values[sel.row][sel.col] : 0;

            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const ref = this.cellEls[r][c];
                    if (!ref) continue;
                    const el = ref.el;
                    let related = false;
                    let same = false;
                    let selected = false;
                    if (sel) {
                        related = r === sel.row || c === sel.col ||
                            (Math.floor(r / boxRows) === selBoxR && Math.floor(c / boxCols) === selBoxC);
                        same = selVal !== 0 && this.values[r][c] === selVal;
                        selected = r === sel.row && c === sel.col;
                    }
                    el.classList.toggle('highlighted', related);
                    el.classList.toggle('same', same);
                    el.classList.toggle('selected', selected);
                    el.setAttribute('aria-selected', selected ? 'true' : 'false');
                }
            }
        }

        updateNumpad() {
            // 不再实时标记「已用完」或「暂不可填」：键盘只保留当前选中格数字的高亮
            const sel = this.selected;
            const selEditable = !!(sel && this.status === 'playing' && !this.isGiven(sel.row, sel.col));
            const selVal = sel ? this.values[sel.row][sel.col] : 0;

            for (let num = 1; num <= this.size; num++) {
                const btn = this.numBtns[num];
                if (!btn) continue;
                const current = selEditable && !this.notesMode && selVal === num;
                btn.classList.toggle('is-current', current);
                btn.setAttribute('aria-pressed', String(current));
            }
            this.el.numpad.classList.toggle('is-idle', !selEditable);
        }

        updateNotesUI() {
            this.el.notes.setAttribute('aria-pressed', String(this.notesMode));
        }

        updateSelectionInfo() {
            const info = this.el.info;
            info.classList.toggle('notes-on', this.notesMode && this.status === 'playing');
            if (this.status === 'won') {
                info.textContent = `本局已完成 · 用时 ${formatTime(this.elapsedSec)}`;
                return;
            }
            if (this.status === 'lost') {
                info.textContent = '本局已结束 · 点「新游戏」或「重来本局」继续挑战';
                return;
            }
            const sel = this.selected;
            if (!sel) {
                info.textContent = this.notesMode
                    ? '笔记模式已开启 · 点选一个空格后输入候选数'
                    : '点选一个空格，或用方向键移动、直接键入数字。';
                return;
            }
            const pos = `第 ${sel.row + 1} 行 · 第 ${sel.col + 1} 列`;
            if (this.isGiven(sel.row, sel.col)) {
                info.textContent = `${pos} · 题目给出的数字，不可修改`;
            } else if (this.values[sel.row][sel.col] !== 0) {
                info.textContent = `${pos} · 已填入 ${this.symbol(this.values[sel.row][sel.col])}，可按 Backspace 擦除`;
            } else if (this.notesMode) {
                info.textContent = `${pos} · 笔记模式：点击数字记录或取消候选`;
            } else {
                info.textContent = `${pos} · 点击数字或直接键入`;
            }
        }

        updateHUD(animateHeart = false) {
            const remaining = Math.max(0, this.maxMistakes - this.mistakes);
            const hearts = this.el.mistakes;
            hearts.textContent = '';
            for (let i = 0; i < this.maxMistakes; i++) {
                const span = document.createElement('span');
                span.className = 'heart' + (i < remaining ? '' : ' lost');
                if (animateHeart && i >= remaining) span.classList.add('breaking');
                span.textContent = '♥';
                span.setAttribute('aria-hidden', 'true');
                hearts.appendChild(span);
            }
            hearts.setAttribute('aria-label', `剩余 ${remaining} 次机会`);
            if (animateHeart) hearts.classList.add('pulse');

            this.el.hints.textContent = String(this.hintsLeft);
            this.el.hintCount.textContent = String(this.hintsLeft);
            this.updateBestDisplay();
            if (animateHeart) {
                setTimeout(() => hearts.classList.remove('pulse'), 550);
            }
        }

        bestKey() {
            return `${this.type}_${this.difficulty}`;
        }

        updateBestDisplay() {
            const best = this.bestTimes[this.bestKey()];
            this.el.bestTime.textContent = typeof best === 'number' ? formatTime(best) : '--:--';
        }

       /* ================= 计时 ================= */

        startTimer() {
            this.stopTimer();
            this.startTs = Date.now();
            this.elapsedSec = 0;
            this.el.time.textContent = '00:00';
            this.timerId = setInterval(() => {
                if (this.status !== 'playing') return;
                const s = Math.floor((Date.now() - this.startTs) / 1000);
                if (s !== this.elapsedSec) {
                    this.elapsedSec = s;
                    this.el.time.textContent = formatTime(s);
                    if (this.currentRecord) {
                        this.currentRecord.elapsedSec = s;
                        this.saveRecords();
                    }
                }
            }, 200);
        }

        stopTimer() {
            if (this.timerId) {
                clearInterval(this.timerId);
                this.timerId = null;
            }
        }

        finishTimer() {
            if (this.timerId) {
                this.elapsedSec = Math.max(0, Math.floor((Date.now() - this.startTs) / 1000));
                this.el.time.textContent = formatTime(this.elapsedSec);
                this.stopTimer();
            }
        }

        /* ================= 进度与快照 ================= */

        progress() {
            let filled = 0;
            for (let r = 0; r < this.size; r++) {
                for (let c = 0; c < this.size; c++) {
                    if (!this.isGiven(r, c) && this.values[r][c] !== 0) filled++;
                }
            }
            return Math.min(1, filled / this.emptyCount);
        }

        pushSnapshot() {
            this.undoStack.push({
                values: this.values.map((row) => row.slice()),
                notes: this.notes.map((row) => row.map((set) => new Set(set))),
                hints: new Set(this.hintCells)
            });
            if (this.undoStack.length > 300) this.undoStack.shift();
        }

        undo() {
            if (this.status !== 'playing') {
                this.toast('本局已结束，先开始新的一局吧');
                return;
            }
            if (!this.undoStack.length) {
                this.toast('没有可以撤销的步骤');
                return;
            }
            const snap = this.undoStack.pop();
            this.values = snap.values;
            this.notes = snap.notes;
            this.hintCells = snap.hints;
            this.renderAllCells();
            this.applyHighlights();
            this.updateNumpad();
            this.updateSelectionInfo();
            if (this.audio) {
                this.audio.onUndo();
                this.audio.setGameState(this.progress(), this.maxMistakes - this.mistakes);
            }
            this.logEvent('撤销上一步');
            this.flashTool(this.el.undo);
        }

        /* ================= 输入逻辑 ================= */

        countValue(num) {
            let count = 0;
            for (let r = 0; r < this.size; r++) {
                for (let c = 0; c < this.size; c++) if (this.values[r][c] === num) count++;
            }
            return count;
        }

        handleNumber(num) {
            if (this.status !== 'playing') {
                this.toast('本局已结束，点「新游戏」再来一局');
                return;
            }
            if (this.countValue(num) >= this.size) {
                this.toast(`数字 ${this.symbol(num)} 已经全部填完啦`);
                return;
            }
            const sel = this.selected;
            if (!sel) {
                this.toast('先点选一个空格，再填数字');
                this.nudgeBoard();
                return;
            }
            const { row, col } = sel;
            if (this.isGiven(row, col)) {
                this.toast('题目给出的数字不能修改');
                this.wiggleCell(row, col);
                return;
            }
            if (this.notesMode) {
                this.toggleNote(row, col, num);
                return;
            }
            if (this.values[row][col] === num) return;
            this.placeNumber(row, col, num);
        }

        placeNumber(row, col, num) {
            const cellEl = this.cellEls[row][col].el;
            const sol = this.game.solution[row][col];
            if (sol !== num) {
                this.mistakes++;
                this.logEvent(`填错 ${this.symbol(num)}（第 ${row + 1} 行第 ${col + 1} 列），剩余 ${this.maxMistakes - this.mistakes} 次机会`);
                this.updateHUD(true);
                cellEl.classList.remove('wrong');
                void cellEl.offsetWidth;
                cellEl.classList.add('wrong');
                if (this.wrongTimer) clearTimeout(this.wrongTimer);
                this.wrongTimer = setTimeout(() => cellEl.classList.remove('wrong'), 520);
                try {
                    if (global.AndroidHost && typeof global.AndroidHost.vibrate === 'function') {
                        global.AndroidHost.vibrate(45);
                    } else if (navigator.vibrate) {
                        navigator.vibrate(110);
                    }
                } catch (err) { /* ignore */ }
                if (this.audio) this.audio.onWrong();
                const left = this.maxMistakes - this.mistakes;
                if (left <= 0) {
                    this.lose();
                } else {
                    this.toast(`数字 ${this.symbol(num)} 不对，还剩 ${left} 次机会`, 'error');
                    this.updateNumpad();
                    if (this.audio) this.audio.setGameState(this.progress(), left);
                }
                return;
            }

            this.pushSnapshot();
            this.values[row][col] = num;
            this.notes[row][col].clear();
            this.hintCells.delete(row + ',' + col);
            this.prunePeerNotes(row, col, num);
            this.renderCell(row, col);
            cellEl.classList.remove('pop');
            void cellEl.offsetWidth;
            cellEl.classList.add('pop');
            if (this.audio) {
                this.audio.onPlace(num);
                this.audio.setGameState(this.progress(), this.maxMistakes - this.mistakes);
            }
            this.logEvent(`填入 ${this.symbol(num)}（第 ${row + 1} 行第 ${col + 1} 列）`);
            this.afterBoardChange({ row, col });
        }

        toggleNote(row, col, num) {
            if (this.values[row][col] !== 0) {
                this.toast('这一格已有数字，先用擦除清空再记笔记');
                this.wiggleCell(row, col);
                return;
            }
            this.pushSnapshot();
            const set = this.notes[row][col];
            const on = !set.has(num);
            if (on) set.add(num);
            else set.delete(num);
            this.renderCell(row, col);
            if (this.audio) this.audio.onNote(on);
            this.logEvent(`${on ? '标记' : '取消'}笔记 ${this.symbol(num)}（第 ${row + 1} 行第 ${col + 1} 列）`);
        }

        prunePeerNotes(row, col, num) {
            const n = this.size;
            const br = this.game.boxRows;
            const bc = this.game.boxCols;
            const r0 = Math.floor(row / br) * br;
            const c0 = Math.floor(col / bc) * bc;
            const seen = new Set();
            const clearAt = (r, c) => {
                const key = r + ',' + c;
                if (seen.has(key)) return;
                seen.add(key);
                if (this.notes[r][c].delete(num)) this.renderCell(r, c);
            };
            for (let i = 0; i < n; i++) {
                clearAt(row, i);
                clearAt(i, col);
            }
            for (let r = r0; r < r0 + br; r++) {
                for (let c = c0; c < c0 + bc; c++) clearAt(r, c);
            }
        }

        handleErase() {
            if (this.status !== 'playing') {
                this.toast('本局已结束，点「新游戏」再来一局');
                return;
            }
            const sel = this.selected;
            if (!sel) {
                this.toast('先选中要擦除的格子');
                return;
            }
            const { row, col } = sel;
            if (this.isGiven(row, col)) {
                this.toast('题目给出的数字不能擦除');
                this.wiggleCell(row, col);
                return;
            }
            if (this.values[row][col] === 0 && this.notes[row][col].size === 0) {
                this.toast('这一格还是空的');
                return;
            }
            this.pushSnapshot();
            this.values[row][col] = 0;
            this.notes[row][col].clear();
            this.hintCells.delete(row + ',' + col);
            this.renderCell(row, col);
            this.flashTool(this.el.erase);
            if (this.audio) {
                this.audio.onErase();
                this.audio.setGameState(this.progress(), this.maxMistakes - this.mistakes);
            }
            this.logEvent(`擦除第 ${row + 1} 行第 ${col + 1} 列`);
            this.afterBoardChange();
        }

        handleHint() {
            if (this.status !== 'playing') {
                this.toast('本局已结束，点「新游戏」再来一局');
                return;
            }
            if (this.hintsLeft <= 0) {
                this.toast('本局提示次数已经用完啦', 'error');
                return;
            }
            const sel = this.selected;
            if (!sel) {
                this.toast('先选中一个空格，再点「提示」');
                this.nudgeBoard();
                return;
            }
            const { row, col } = sel;
            if (this.isGiven(row, col) || this.values[row][col] !== 0) {
                this.toast('请选中一个空格再使用提示');
                return;
            }
            this.pushSnapshot();
            const ans = this.game.getHint(row, col);
            this.values[row][col] = ans;
            this.notes[row][col].clear();
            this.hintCells.add(row + ',' + col);
            this.hintsLeft--;
            this.prunePeerNotes(row, col, ans);
            this.renderCell(row, col);
            const cellEl = this.cellEls[row][col].el;
            cellEl.classList.remove('hint-flash');
            void cellEl.offsetWidth;
            cellEl.classList.add('hint-flash');
            setTimeout(() => cellEl.classList.remove('hint-flash'), 1050);
            this.updateHUD();
            this.flashTool(this.el.hint);
            if (this.audio) {
                this.audio.onHint();
                this.audio.setGameState(this.progress(), this.maxMistakes - this.mistakes);
            }
            this.logEvent(`使用提示 ${this.symbol(ans)}（第 ${row + 1} 行第 ${col + 1} 列），剩余 ${this.hintsLeft} 次`);
            this.afterBoardChange({ row, col });
        }

        toggleNotes() {
            if (this.status !== 'playing') return;
            this.notesMode = !this.notesMode;
            this.updateNotesUI();
            this.updateNumpad();
            this.updateSelectionInfo();
            this.flashTool(this.el.notes);
            if (this.audio) this.audio.onNote(this.notesMode);
            this.logEvent(this.notesMode ? '开启笔记模式' : '关闭笔记模式');
            this.toast(this.notesMode ? '笔记模式：在空格里记录候选数' : '笔记模式已关闭');
        }

        afterBoardChange(meta) {
            const n = this.size;
            this.applyHighlights();
            this.updateNumpad();
            this.updateSelectionInfo();

            let filled = 0;
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) if (this.values[r][c] !== 0) filled++;
            }
            const total = n * n;
            if (filled === total) {
                this.win();
                return;
            }

            if (meta && typeof meta.row === 'number' && this.status === 'playing') {
                const { row, col } = meta;
                const br = this.game.boxRows;
                const bc = this.game.boxCols;
                const flash = new Set();
                let completed = false;

                let rowFull = true;
                for (let c = 0; c < n && rowFull; c++) if (!this.values[row][c]) rowFull = false;
                if (rowFull) {
                    completed = true;
                    for (let c = 0; c < n; c++) flash.add(row + ',' + c);
                }
                let colFull = true;
                for (let r = 0; r < n && colFull; r++) if (!this.values[r][col]) colFull = false;
                if (colFull) {
                    completed = true;
                    for (let r = 0; r < n; r++) flash.add(r + ',' + col);
                }
                const r0 = Math.floor(row / br) * br;
                const c0 = Math.floor(col / bc) * bc;
                let boxFull = true;
                for (let r = r0; r < r0 + br && boxFull; r++) {
                    for (let c = c0; c < c0 + bc; c++) {
                        if (!this.values[r][c]) {
                            boxFull = false;
                            break;
                        }
                    }
                }
                if (boxFull) {
                    completed = true;
                    for (let r = r0; r < r0 + br; r++) {
                        for (let c = c0; c < c0 + bc; c++) flash.add(r + ',' + c);
                    }
                }
                if (completed) {
                    const done = [];
                    if (rowFull) done.push('一行');
                    if (colFull) done.push('一列');
                    if (boxFull) done.push('一宫');
                    this.logEvent(`完成${done.join('、')}`);
                    if (this.audio) this.audio.onLineComplete();
                    flash.forEach((key) => {
                        const [r, c] = key.split(',').map(Number);
                        const el = this.cellEls[r][c].el;
                        el.classList.remove('line-flash');
                        void el.offsetWidth;
                        el.classList.add('line-flash');
                        setTimeout(() => el.classList.remove('line-flash'), 620);
                    });
                }
            }
        }

        /* ================= 胜负流程 ================= */

        lockBoard() {
            this.el.boardWrap.classList.add('is-ended');
            this.updateNumpad();
        }

        win() {
            if (this.status !== 'playing') return;
            this.status = 'won';
            this.finishTimer();
            this.finishRecord('通关', 'won');
            const time = this.elapsedSec;
            const key = this.bestKey();
            const prev = this.bestTimes[key];
            const isBest = typeof prev !== 'number' || time < prev;
            if (isBest) {
                this.bestTimes[key] = time;
                writeStore(STORAGE.best, this.bestTimes);
            }
            const token = this.activeGameToken;
            this.lockBoard();
            this.updateHUD();
            this.updateSelectionInfo();
            if (this.audio) {
                this.audio.setGameState(1, this.maxMistakes - this.mistakes);
                this.audio.onWin();
            }
            this.launchConfetti();
            setTimeout(() => {
                if (this.activeGameToken !== token || this.status !== 'won') return;
                this.showResult({ won: true, time, isBest });
            }, 700);
        }

        lose() {
            if (this.status !== 'playing') return;
            this.status = 'lost';
            this.finishTimer();
            this.finishRecord('机会用完，本局失败', 'lost');
            const token = this.activeGameToken;
            this.lockBoard();
            this.updateSelectionInfo();
            if (this.audio) this.audio.onLose();
            setTimeout(() => {
                if (this.activeGameToken !== token || this.status !== 'lost') return;
                this.showResult({ won: false });
            }, 520);
        }

        /* ================= 弹窗 ================= */

        showResult({ won, time, isBest }) {
            const typeLabel = SudokuGame.TYPES[this.type].label;
            const diffLabel = DIFF_LABELS[this.difficulty];
            const badge = this.el.modalBadge;
            badge.className = 'modal-badge ' + (won ? 'win' : 'lose');
            badge.textContent = won ? '★' : '♡';

            if (won) {
                this.el.modalTitle.textContent = isBest ? '新纪录！' : '漂亮，解开了！';
                this.el.modalText.textContent = `你完成了「${typeLabel} · ${diffLabel}」，用时 ${formatTime(time)}。`;
                const best = this.bestTimes[this.bestKey()];
                this.el.modalStats.hidden = false;
                this.el.modalStats.innerHTML =
                    `<div class="result-stat"><span class="rs-label">用时</span><span class="rs-value">${formatTime(time)}</span></div>` +
                    `<div class="result-stat${isBest ? ' highlight' : ''}"><span class="rs-label">${isBest ? '新纪录' : '最佳用时'}</span><span class="rs-value">${formatTime(best)}</span></div>` +
                    `<div class="result-stat"><span class="rs-label">本局失误</span><span class="rs-value">${this.mistakes} 次</span></div>`;
                this.setModalActions([
                    { act: 'retry', label: '再来一局', cls: 'btn-primary' },
                    { act: 'focusDiff', label: '换个难度', cls: 'btn-ghost' },
                    { act: 'close', label: '关闭', cls: 'btn-ghost' }
                ]);
            } else {
                this.el.modalTitle.textContent = '机会用完了';
                this.el.modalText.textContent = `你在「${typeLabel} · ${diffLabel}」用完了 3 次机会。别灰心，再试一次吧。`;
                this.el.modalStats.hidden = true;
                this.el.modalStats.innerHTML = '';
                this.setModalActions([
                    { act: 'retry', label: '重新开始', cls: 'btn-primary' },
                    { act: 'close', label: '关闭', cls: 'btn-ghost' }
                ]);
            }
            this.modalDismissible = false;
            this.modalOpen = true;
            this.el.modal.hidden = false;
            const primary = this.el.modalActions.querySelector('.btn-primary');
            if (primary) setTimeout(() => primary.focus({ preventScroll: true }), 60);
        }

        showConfirm({ title, text, okLabel, cancelLabel = '取消', onOk }) {
            this.el.modalBadge.className = 'modal-badge confirm';
            this.el.modalBadge.textContent = '↺';
            this.el.modalTitle.textContent = title;
            this.el.modalText.textContent = text;
            this.el.modalStats.hidden = true;
            this.el.modalStats.innerHTML = '';
            this.setModalActions([
                { act: 'cancel', label: cancelLabel, cls: 'btn-ghost' },
                { act: 'confirm', label: okLabel, cls: 'btn-primary' }
            ]);
            this.confirmCallback = onOk;
            this.modalDismissible = true;
            this.modalOpen = true;
            this.el.modal.hidden = false;
            const okBtn = this.el.modalActions.querySelector('.btn-primary');
            if (okBtn) setTimeout(() => okBtn.focus({ preventScroll: true }), 60);
        }

        setModalActions(actions) {
            const box = this.el.modalActions;
            box.textContent = '';
            actions.forEach((a) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'btn ' + (a.cls || 'btn-ghost');
                btn.dataset.act = a.act;
                btn.textContent = a.label;
                box.appendChild(btn);
            });
        }

        handleModalAction(act) {
            if (act === 'retry') {
                this.startNewGame();
            } else if (act === 'close') {
                this.closeModal();
            } else if (act === 'cancel') {
                this.closeModal(true);
            } else if (act === 'confirm') {
                const cb = this.confirmCallback;
                this.confirmCallback = null;
                this.closeModal(true);
                if (cb) cb();
            } else if (act === 'focusDiff') {
                this.closeModal();
                this.el.difficulty.focus({ preventScroll: true });
                this.el.difficulty.scrollIntoView({ behavior: 'smooth', block: 'center' });
                this.flashTool(this.el.difficulty);
            }
        }

        closeModal(silent = false) {
            this.el.modal.hidden = true;
            this.modalOpen = false;
            this.confirmCallback = null;
            if (!silent && this.status !== 'playing') {
                const text = this.status === 'won'
                    ? `已完成 · 用时 ${formatTime(this.elapsedSec)}`
                    : '机会用完啦';
                this.showBanner(text + ' · 再来一局？');
            }
        }

        showBanner(text) {
            this.el.bannerText.textContent = text;
            this.el.boardBanner.hidden = false;
        }

        hideBanner() {
            this.el.boardBanner.hidden = true;
        }

        /* ================= 键盘 ================= */

        onKeyDown(e) {
            const key = e.key;
            if (this.recordsOpen) {
                if (key === 'Escape') {
                    e.preventDefault();
                    this.closeRecords();
                }
                return;
            }
            if (this.modalOpen) {
                if (key === 'Escape') {
                    e.preventDefault();
                    if (this.modalDismissible) this.handleModalAction('cancel');
                } else if (key === 'Enter' || key === ' ') {
                    const primary = this.el.modalActions.querySelector('.btn-primary');
                    if (primary) {
                        e.preventDefault();
                        primary.click();
                    }
                }
                return;
            }

            const tag = (e.target && e.target.tagName) || '';
            const mod = e.ctrlKey || e.metaKey;
            if (mod && (key === 'z' || key === 'Z')) {
                e.preventDefault();
                this.undo();
                return;
            }
            if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
            if (e.altKey || mod) return;

            switch (key) {
                case 'ArrowUp':
                    e.preventDefault();
                    this.moveSelection(-1, 0);
                    return;
                case 'ArrowDown':
                    e.preventDefault();
                    this.moveSelection(1, 0);
                    return;
                case 'ArrowLeft':
                    e.preventDefault();
                    this.moveSelection(0, -1);
                    return;
                case 'ArrowRight':
                    e.preventDefault();
                    this.moveSelection(0, 1);
                    return;
                case 'Backspace':
                case 'Delete':
                    e.preventDefault();
                    this.handleErase();
                    return;
                case 'Escape':
                    if (this.selected) {
                        this.selected = null;
                        this.applyHighlights();
                        this.updateNumpad();
                        this.updateSelectionInfo();
                    }
                    return;
                case 'n':
                case 'N':
                    e.preventDefault();
                    this.toggleNotes();
                    return;
                case 'h':
                case 'H':
                    e.preventDefault();
                    this.handleHint();
                    return;
                case 'm':
                case 'M':
                    e.preventDefault();
                    this.toggleSound();
                    return;
                default:
                    break;
            }

            if (key >= '1' && key <= '9') {
                e.preventDefault();
                const num = Number(key);
                if (num <= this.size) this.handleNumber(num);
                return;
            }
            if (key.length === 1) {
                const code = key.toUpperCase().charCodeAt(0);
                if (code >= 65 && code <= 71) {
                    const num = code - 65 + 10;
                    if (num <= this.size) {
                        e.preventDefault();
                        this.handleNumber(num);
                    }
                }
            }
        }

        moveSelection(dr, dc) {
            if (this.status !== 'playing') return;
            const n = this.size;
            if (!this.selected) {
                this.select(0, 0);
                return;
            }
            const r = (this.selected.row + dr + n) % n;
            const c = (this.selected.col + dc + n) % n;
            this.select(r, c);
            const el = this.cellEls[r][c].el;
            if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }

        /* ================= 游戏记录 ================= */

        formatDate(ts) {
            const d = new Date(ts);
            const p = (n) => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
        }

        recordContent() {
            const typeLabel = SudokuGame.TYPES[this.type] ? SudokuGame.TYPES[this.type].label : this.type;
            const diffLabel = DIFF_LABELS[this.difficulty] || this.difficulty;
            const seed = String((this.game.seed >>> 0).toString(16).toUpperCase()).padStart(8, '0');
            return `${typeLabel} · ${diffLabel} · 题目 #${seed}`;
        }

        saveRecords() {
            this.records = this.records.slice(0, MAX_RECORDS);
            writeStore(STORAGE.records, this.records);
        }

        startRecord(initialEvent) {
            const now = Date.now();
            this.currentRecord = {
                id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
                startedAt: now,
                date: this.formatDate(now),
                content: this.recordContent(),
                events: [initialEvent || '开始游戏'],
                elapsedSec: 0,
                status: 'playing'
            };
            this.records.unshift(this.currentRecord);
            this.saveRecords();
        }

        syncRecordTime() {
            if (!this.currentRecord || this.currentRecord.status !== 'playing') return;
            this.currentRecord.elapsedSec = Math.max(this.elapsedSec, Math.floor((Date.now() - this.startTs) / 1000));
            this.saveRecords();
        }

        logEvent(text) {
            if (!this.currentRecord || this.currentRecord.status !== 'playing') return;
            this.syncRecordTime();
            const event = `${formatTime(this.currentRecord.elapsedSec)} ${text}`;
            this.currentRecord.events.push(event);
            if (this.currentRecord.events.length > MAX_EVENTS) {
                this.currentRecord.events.splice(1, this.currentRecord.events.length - MAX_EVENTS);
            }
            this.saveRecords();
        }

        finishRecord(eventText, status) {
            if (!this.currentRecord) return;
            this.syncRecordTime();
            if (eventText) {
                this.currentRecord.events.push(`${formatTime(this.currentRecord.elapsedSec)} ${eventText}`);
            }
            this.currentRecord.status = status;
            this.currentRecord.endedAt = Date.now();
            this.saveRecords();
            this.currentRecord = null;
        }

        openRecords() {
            this.renderRecords();
            this.recordsOpen = true;
            this.el.recordsModal.hidden = false;
            this.el.recordsClose.focus({ preventScroll: true });
        }

        closeRecords() {
            this.recordsOpen = false;
            this.el.recordsModal.hidden = true;
        }

        requestClearRecords() {
            this.showConfirm({
                title: '清空游戏记录？',
                text: '将删除本机保存的全部游戏记录，且不可恢复；当前对局会重新生成一条记录。',
                okLabel: '清空记录',
                onOk: () => {
                    this.records = [];
                    this.currentRecord = null;
                    this.saveRecords();
                    if (this.status === 'playing') this.startRecord('开始游戏（记录已清空）');
                    this.renderRecords();
                    this.toast('游戏记录已清空');
                }
            });
        }

        renderRecords() {
            const list = this.el.recordsList;
            list.textContent = '';
            this.el.recordsSummary.textContent = this.records.length
                ? `共 ${this.records.length} 条 · 按时间倒序保存在本机`
                : '按时间倒序保存在本机';

            if (!this.records.length) {
                const empty = document.createElement('div');
                empty.className = 'record-empty';
                empty.textContent = '还没有游戏记录，开始一局后会自动记录日期、内容、事件与用时。';
                list.appendChild(empty);
                return;
            }

            const frag = document.createDocumentFragment();
            for (const rec of this.records) {
                const item = document.createElement('article');
                item.className = 'record-item';

                const top = document.createElement('div');
                top.className = 'record-top';
                const status = document.createElement('span');
                const st = rec.status || 'playing';
                status.className = 'record-status' + (st === 'won' ? ' won' : st === 'lost' ? ' lost' : st === 'playing' ? '' : ' ended');
                status.textContent = RECORD_STATUS[st] || st;
                const dateStr = document.createElement('span');
                dateStr.className = 'record-label';
                dateStr.textContent = rec.date || '';
                top.appendChild(status);
                top.appendChild(dateStr);
                item.appendChild(top);

                const grid = document.createElement('div');
                grid.className = 'record-grid';

                const addField = (label, value, cls = '') => {
                    const field = document.createElement('div');
                    field.className = 'record-field' + (cls ? ' ' + cls : '');
                    const l = document.createElement('span');
                    l.className = 'record-label';
                    l.textContent = label;
                    const v = document.createElement('span');
                    v.className = 'record-value' + (cls.includes('mono') ? ' mono' : '');
                    v.textContent = value;
                    field.appendChild(l);
                    field.appendChild(v);
                    grid.appendChild(field);
                };

                const events = Array.isArray(rec.events) ? rec.events : [];
                const summary = events.length
                    ? (events.length <= 3 ? events.join(' · ') : `${events[0]} · … · ${events.slice(-2).join(' · ')}`)
                    : '无事件';

                addField('日期', rec.date || '');
                addField('游戏用时', formatTime(rec.elapsedSec || 0), 'mono');
                addField('游戏内容', rec.content || '', 'wide');
                addField('游戏事件', summary, 'wide');

                if (events.length > 3) {
                    const details = document.createElement('details');
                    details.className = 'record-events';
                    const sum = document.createElement('summary');
                    sum.textContent = `展开全部事件（${events.length} 条）`;
                    const ol = document.createElement('ol');
                    ol.className = 'record-event-list';
                    for (const ev of events) {
                        const li = document.createElement('li');
                        li.textContent = ev;
                        ol.appendChild(li);
                    }
                    details.appendChild(sum);
                    details.appendChild(ol);
                    grid.appendChild(details);
                }

                item.appendChild(grid);
                frag.appendChild(item);
            }
            list.appendChild(frag);
        }

        /* ================= 反馈小工具 ================= */

        toast(message, type = 'info') {
            const el = this.el.toast;
            el.textContent = message;
            el.className = `toast show ${type}`;
            if (this.toastTimer) clearTimeout(this.toastTimer);
            this.toastTimer = setTimeout(() => {
                el.className = `toast ${type}`;
            }, 1900);
        }

        flashTool(button) {
            if (!button || !button.animate) return;
            try {
                button.classList.remove('is-flash');
                void button.offsetWidth;
                button.classList.add('is-flash');
                setTimeout(() => button.classList.remove('is-flash'), 420);
            } catch (err) { /* ignore */ }
        }

        flashKey(btn) {
            try {
                btn.classList.add('pressed');
                setTimeout(() => btn.classList.remove('pressed'), 120);
            } catch (err) { /* ignore */ }
        }

        nudgeBoard() {
            const grid = this.el.grid;
            if (!grid.animate) return;
            try {
                grid.animate(
                    [{ transform: 'scale(1)' }, { transform: 'scale(0.984)' }, { transform: 'scale(1)' }],
                    { duration: 220, easing: 'ease-out' }
                );
            } catch (err) { /* ignore */ }
        }

        wiggleCell(row, col) {
            const el = this.cellEls[row] && this.cellEls[row][col] && this.cellEls[row][col].el;
            if (!el || !el.animate) return;
            try {
                el.animate(
                    [
                        { transform: 'translateX(0)' },
                        { transform: 'translateX(-4px)' },
                        { transform: 'translateX(4px)' },
                        { transform: 'translateX(-3px)' },
                        { transform: 'translateX(0)' }
                    ],
                    { duration: 260, easing: 'ease-in-out' }
                );
            } catch (err) { /* ignore */ }
        }

        launchConfetti() {
            if (global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const canvas = document.createElement('canvas');
            canvas.id = 'confettiCanvas';
            document.body.appendChild(canvas);
            const dpr = Math.min(global.devicePixelRatio || 1, 2);
            const W = global.innerWidth;
            const H = global.innerHeight;
            canvas.width = Math.floor(W * dpr);
            canvas.height = Math.floor(H * dpr);
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                canvas.remove();
                return;
            }
            ctx.scale(dpr, dpr);
            const colors = ['#2f55a4', '#7fa3ff', '#d9694a', '#e6a83c', '#2f9e77', '#f2c15a', '#f08a66'];
            const count = W < 560 ? 90 : 150;
            const parts = [];
            for (let i = 0; i < count; i++) {
                parts.push({
                    x: Math.random() * W,
                    y: -20 - Math.random() * H * 0.5,
                    w: 6 + Math.random() * 6,
                    h: 8 + Math.random() * 8,
                    vx: (Math.random() - 0.5) * 2.4,
                    vy: 2.2 + Math.random() * 3.4,
                    rot: Math.random() * Math.PI,
                    vr: (Math.random() - 0.5) * 0.3,
                    color: colors[Math.floor(Math.random() * colors.length)],
                    round: Math.random() < 0.3
                });
            }
            const start = performance.now();
            const duration = 3000;
            const frame = (now) => {
                const t = now - start;
                ctx.clearRect(0, 0, W, H);
                const fadeStart = duration - 600;
                ctx.globalAlpha = t > fadeStart ? Math.max(0, 1 - (t - fadeStart) / 600) : 1;
                for (let i = 0; i < parts.length; i++) {
                    const p = parts[i];
                    p.x += p.vx;
                    p.y += p.vy;
                    p.vy += 0.025;
                    p.rot += p.vr;
                    if (p.y > H + 24 && t < fadeStart) {
                        p.y = -20;
                        p.x = Math.random() * W;
                        p.vy = 2.2 + Math.random() * 3.4;
                    }
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rot);
                    ctx.fillStyle = p.color;
                    if (p.round) {
                        ctx.beginPath();
                        ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
                        ctx.fill();
                    } else {
                        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * (0.55 + 0.45 * Math.abs(Math.cos(p.rot * 1.4))));
                    }
                    ctx.restore();
                }
                ctx.globalAlpha = 1;
                if (t < duration) {
                    global.requestAnimationFrame(frame);
                } else {
                    canvas.remove();
                }
            };
            global.requestAnimationFrame(frame);
        }
    }

    global.SudokuUI = SudokuUI;
})(typeof window !== 'undefined' ? window : globalThis);
