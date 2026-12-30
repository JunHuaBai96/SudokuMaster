/*
 * SudokuMaster - 数独核心逻辑（纯计算，不依赖 DOM）
 *
 * 玩法类型：
 *   mini4    4×4  宫格 2×2
 *   mini6    6×6  宫格 2×3（2 行 × 3 列）
 *   standard 9×9  宫格 3×3
 *   large12  12×12 宫格 3×4（3 行 × 4 列），符号 1-9、A-C
 *   large16  16×16 宫格 4×4，符号 1-9、A-G
 */
(function (global) {
    'use strict';

    const SYMBOLS = '123456789ABCDEFG';

    const TYPES = {
        mini4: { size: 4, box: [2, 2], label: '迷你数独 4×4' },
        mini6: { size: 6, box: [2, 3], label: '迷你数独 6×6' },
        standard: { size: 9, box: [3, 3], label: '标准数独 9×9' },
        large12: { size: 12, box: [3, 4], label: '大数独 12×12' },
        large16: { size: 16, box: [4, 4], label: '超大数独 16×16' }
    };

    // 不同难度下“挖空”的比例（相对总格数）。大棋盘适当降低，兼顾生成速度与可解性。
    const DIFFICULTY = {
        easy: { label: '简单', small: 0.38, large: 0.32, budgetMs: 1200 },
        medium: { label: '中等', small: 0.48, large: 0.42, budgetMs: 1600 },
        hard: { label: '困难', small: 0.58, large: 0.50, budgetMs: 2200 }
    };

    class SudokuGame {
        constructor(type = 'standard', difficulty = 'medium') {
            this.GAME_TYPES = {
                MINI4: 'mini4',
                MINI6: 'mini6',
                STANDARD: 'standard',
                LARGE12: 'large12',
                LARGE16: 'large16'
            };

            this.difficulty = DIFFICULTY[difficulty] ? difficulty : 'medium';
            this.setType(type);
            this.grid = [];
            this.puzzle = [];
            this.solution = [];
            this.generatePuzzle(this.difficulty);
        }

        static get TYPES() {
            return TYPES;
        }

        static symbolFor(value) {
            return value >= 1 && value <= SYMBOLS.length ? SYMBOLS[value - 1] : '';
        }

        /** 根据玩法类型更新尺寸与宫格配置，并重置棋盘 */
        setType(type) {
            const conf = TYPES[type] ? type : 'standard';
            this.type = conf;
            this.size = TYPES[conf].size;
            this.boxRows = TYPES[conf].box[0];
            this.boxCols = TYPES[conf].box[1];
            // 兼容旧字段：宫格尺寸，统一为 [行, 列]
            this.boxSize = [this.boxRows, this.boxCols];
            this.boxCells = this.boxRows * this.boxCols;
            this._boxIndex = new Int16Array(this.size * this.size);
            for (let r = 0; r < this.size; r++) {
                for (let c = 0; c < this.size; c++) {
                    this._boxIndex[r * this.size + c] =
                        Math.floor(r / this.boxRows) * this.boxCols + Math.floor(c / this.boxCols);
                }
            }
            this._rng = null;
            this.grid = this._emptyGrid();
            this.puzzle = this._emptyGrid();
            this.solution = this._emptyGrid();
        }

        _emptyGrid() {
            return Array.from({ length: this.size }, () => new Array(this.size).fill(0));
        }

        /** 生成指定难度的新谜题，返回 { puzzle, solution } */
        generatePuzzle(difficulty = 'medium') {
            const conf = DIFFICULTY[difficulty] ? difficulty : 'medium';
            this.difficulty = conf;
            const cfg = DIFFICULTY[conf];

            // 每次生成使用独立随机源，避免同一毫秒内生成出相同题目
            const seed = ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
            this._rng = SudokuGame.mulberry32(seed);
            this.seed = seed;

            const solution = this._generateSolution();
            const puzzle = solution.map((row) => row.slice());

            const total = this.size * this.size;
            const factor = this.size <= 9 ? cfg.small : cfg.large;
            const targetHoles = Math.floor(total * factor);
            const deadline = Date.now() + cfg.budgetMs;

            // 随机顺序挖空，每挖一格都用 MRV 求解器验证“唯一解”
            const order = Array.from({ length: total }, (_, i) => i);
            SudokuGame.shuffle(order, this._rng);

            let holes = 0;
            for (let i = 0; i < order.length && holes < targetHoles; i++) {
                if ((i & 7) === 0 && Date.now() > deadline) break;
                const p = order[i];
                const r = (p / this.size) | 0;
                const c = p % this.size;
                const backup = puzzle[r][c];
                puzzle[r][c] = 0;
                // 节点预算保证单次验证耗时有上界；超出预算视为“无法证明唯一”，保留该线索
                const solutions = this._countSolutions(puzzle, 2, 6000);
                if (solutions === 1) {
                    holes++;
                } else {
                    puzzle[r][c] = backup;
                }
            }

            this.puzzle = puzzle;
            this.solution = solution;
            this.grid = puzzle.map((row) => row.slice());
            return { puzzle: this.puzzle, solution: this.solution };
        }

        /** 随机化回溯 + 最小剩余候选（MRV）生成完整解 */
        _generateSolution() {
            const n = this.size;
            const full = (1 << (n + 1)) - 2; // 位 1..n 分别代表数字 1..n
            const grid = this._emptyGrid();
            const rowMask = new Int32Array(n);
            const colMask = new Int32Array(n);
            const boxMask = new Int32Array(n);
            const cells = new Int16Array(n * n);
            let len = 0;

            const rng = this._rng;
            const rec = () => {
                if (len === 0) return true;
                // 选候选数最少的空格
                let bestPos = -1;
                let bestMask = 0;
                let bestCount = n + 1;
                for (let i = 0; i < len; i++) {
                    const p = cells[i];
                    const r = (p / n) | 0;
                    const c = p % n;
                    const bi = this._boxIndex[p];
                    const avail = full & ~(rowMask[r] | colMask[c] | boxMask[bi]);
                    const cnt = SudokuGame.popcount(avail);
                    if (cnt === 0) return false;
                    if (cnt < bestCount) {
                        bestCount = cnt;
                        bestPos = i;
                        bestMask = avail;
                        if (cnt === 1) break;
                    }
                }

                // 把选中的格子换到末尾并从待填列表中移除
                const pos = cells[bestPos];
                cells[bestPos] = cells[len - 1];
                cells[len - 1] = pos;
                len--;

                const r = (pos / n) | 0;
                const c = pos % n;
                const bi = this._boxIndex[pos];

                // 随机顺序尝试候选数
                const candidates = [];
                let m = bestMask;
                while (m) {
                    const bit = m & -m;
                    m ^= bit;
                    candidates.push(bit);
                }
                for (let i = candidates.length - 1; i > 0; i--) {
                    const j = Math.floor(rng() * (i + 1));
                    const t = candidates[i];
                    candidates[i] = candidates[j];
                    candidates[j] = t;
                }

                for (let i = 0; i < candidates.length; i++) {
                    const bit = candidates[i];
                    const v = 31 - Math.clz32(bit);
                    rowMask[r] |= bit;
                    colMask[c] |= bit;
                    boxMask[bi] |= bit;
                    grid[r][c] = v;
                    if (rec()) return true;
                    rowMask[r] ^= bit;
                    colMask[c] ^= bit;
                    boxMask[bi] ^= bit;
                    grid[r][c] = 0;
                }

                len++;
                cells[len - 1] = pos;
                return false;
            };

            for (let p = 0; p < n * n; p++) cells[len++] = p;
            const ok = rec();
            // 理论上随机化 DFS 总能填满；若异常则退回顺序构造，保证不返回空盘
            return ok ? grid : this._fallbackSolution();
        }

        /** 兜底：用移位公式构造一个合法终盘（仅在随机回溯异常时使用） */
        _fallbackSolution() {
            const n = this.size;
            const br = this.boxRows;
            const bc = this.boxCols;
            const grid = this._emptyGrid();
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    grid[r][c] = (((r % br) * bc + Math.floor(r / br) + c) % n) + 1;
                }
            }
            return grid;
        }

        /**
         * 计算 grid 的解的数量，最多统计到 limit 个（MRV + 位运算）。
         * nodeLimit 限制搜索节点数，超出时返回 -1（表示“无法在预算内判定”），避免大棋盘极端盘面卡死。
         */
        _countSolutions(grid, limit = 2, nodeLimit = Infinity) {
            const n = this.size;
            const full = (1 << (n + 1)) - 2; // 位 1..n 分别代表数字 1..n
            const rowMask = new Int32Array(n);
            const colMask = new Int32Array(n);
            const boxMask = new Int32Array(n);
            const cells = new Int16Array(n * n);
            let len = 0;

            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const v = grid[r][c];
                    if (v) {
                        if (v < 1 || v > n) return 0;
                        const bit = 1 << v;
                        const bi = this._boxIndex[r * n + c];
                        if ((rowMask[r] & bit) || (colMask[c] & bit) || (boxMask[bi] & bit)) return 0;
                        rowMask[r] |= bit;
                        colMask[c] |= bit;
                        boxMask[bi] |= bit;
                    } else {
                        cells[len++] = r * n + c;
                    }
                }
            }

            let count = 0;
            let nodes = 0;
            let aborted = false;
            const rec = (remaining) => {
                if (count >= limit || aborted) return;
                if (++nodes > nodeLimit) {
                    aborted = true;
                    return;
                }
                if (remaining === 0) {
                    count++;
                    return;
                }
                let bestPos = -1;
                let bestMask = 0;
                let bestCount = n + 1;
                for (let i = 0; i < remaining; i++) {
                    const p = cells[i];
                    const r = (p / n) | 0;
                    const c = p % n;
                    const bi = this._boxIndex[p];
                    const avail = full & ~(rowMask[r] | colMask[c] | boxMask[bi]);
                    const cnt = SudokuGame.popcount(avail);
                    if (cnt === 0) return;
                    if (cnt < bestCount) {
                        bestCount = cnt;
                        bestPos = i;
                        bestMask = avail;
                        if (cnt === 1) break;
                    }
                }

                const pos = cells[bestPos];
                cells[bestPos] = cells[remaining - 1];
                cells[remaining - 1] = pos;

                const r = (pos / n) | 0;
                const c = pos % n;
                const bi = this._boxIndex[pos];
                let m = bestMask;
                while (m) {
                    const bit = m & -m;
                    m ^= bit;
                    rowMask[r] |= bit;
                    colMask[c] |= bit;
                    boxMask[bi] |= bit;
                    rec(remaining - 1);
                    rowMask[r] ^= bit;
                    colMask[c] ^= bit;
                    boxMask[bi] ^= bit;
                    if (count >= limit) break;
                }
            };

            rec(len);
            return aborted ? -1 : count;
        }

        /** 是否为合法棋盘（无重复，不要求填满） */
        isValid(row, col, num) {
            if (num < 1 || num > this.size) return false;
            for (let i = 0; i < this.size; i++) {
                if (i !== col && this.grid[row][i] === num) return false;
                if (i !== row && this.grid[i][col] === num) return false;
            }
            const br = this.boxRows;
            const bc = this.boxCols;
            const boxRow = Math.floor(row / br) * br;
            const boxCol = Math.floor(col / bc) * bc;
            for (let i = 0; i < br; i++) {
                for (let j = 0; j < bc; j++) {
                    const rr = boxRow + i;
                    const cc = boxCol + j;
                    if ((rr !== row || cc !== col) && this.grid[rr][cc] === num) return false;
                }
            }
            return true;
        }

        getHint(row, col) {
            return this.solution[row][col] || 0;
        }

        isComplete(userGrid) {
            for (let i = 0; i < this.size; i++) {
                for (let j = 0; j < this.size; j++) {
                    if (!userGrid[i][j]) return false;
                }
            }
            return true;
        }

        checkSolution(userGrid) {
            for (let i = 0; i < this.size; i++) {
                for (let j = 0; j < this.size; j++) {
                    if (userGrid[i][j] !== this.solution[i][j]) return false;
                }
            }
            return true;
        }

        /** 判断在 (row,col) 填入 num 是否与当前盘面冲突（用于键盘可用性提示） */
        hasConflict(userGrid, row, col, num) {
            const n = this.size;
            for (let i = 0; i < n; i++) {
                if (i !== col && userGrid[row][i] === num) return true;
                if (i !== row && userGrid[i][col] === num) return true;
            }
            const br = this.boxRows;
            const bc = this.boxCols;
            const r0 = Math.floor(row / br) * br;
            const c0 = Math.floor(col / bc) * bc;
            for (let r = r0; r < r0 + br; r++) {
                for (let c = c0; c < c0 + bc; c++) {
                    if ((r !== row || c !== col) && userGrid[r][c] === num) return true;
                }
            }
            return false;
        }

        static popcount(x) {
            x = x - ((x >> 1) & 0x55555555);
            x = (x & 0x33333333) + ((x >> 2) & 0x33333333);
            return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24;
        }

        static shuffle(arr, rng) {
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(rng() * (i + 1));
                const t = arr[i];
                arr[i] = arr[j];
                arr[j] = t;
            }
            return arr;
        }

        static mulberry32(seed) {
            let a = seed >>> 0;
            return function () {
                a = (a + 0x6d2b79f5) | 0;
                let t = Math.imul(a ^ (a >>> 15), 1 | a);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        }
    }

    global.SudokuGame = SudokuGame;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { SudokuGame, TYPES, DIFFICULTY, SYMBOLS };
    }
})(typeof window !== 'undefined' ? window : globalThis);
