/*
 * SudokuMaster - 互动式背景音乐引擎（纯 Web Audio 实时合成，无外部音频文件）
 *
 * 设计：
 *  - 背景层：D 大调五声音阶的生成式环境音乐（铺底和弦 Pad + 贝斯 + 拨弦旋律 + 轻打击）
 *  - 互动层：落子、提示、完成一行/一列/一宫、失误、胜利、失败都有对应的乐音反馈
 *  - 自适应：随着盘面填得越满，编曲层次越丰富；剩余机会越少，色彩越低沉（tension）
 */
(function (global) {
    'use strict';

    const PENTA = [0, 2, 4, 7, 9]; // D 大调五声音阶：D E F# A B
    const CHORDS = [
        { bass: 38, tones: [50, 57, 62, 66] }, // D
        { bass: 35, tones: [47, 54, 59, 62] }, // Bm
        { bass: 43, tones: [50, 55, 59, 62] }, // G
        { bass: 45, tones: [52, 57, 61, 64] }  // A
    ];

    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    class MusicEngine {
        constructor(options = {}) {
            this.supported = !!(global.AudioContext || global.webkitAudioContext);
            this.enabled = false;
            this.volume = clamp(typeof options.volume === 'number' ? options.volume : 0.55, 0, 1);
            this.bpm = 76;
            this.ctx = null;
            this.nodes = null;
            this.running = false;
            this.timer = null;
            this.stepIndex = 0;
            this.nextStepTime = 0;
            this.intensity = 0.12;
            this.targetIntensity = 0.12;
            this.tension = 0;
            this.targetTension = 0;
            this._noise = null;
            this._visibilityBound = false;
        }

        /* ---------- 生命周期 ---------- */

        _ensure() {
            if (this.ctx) return;
            const AC = global.AudioContext || global.webkitAudioContext;
            const ctx = new AC({ latencyHint: 'interactive' });
            this.ctx = ctx;

            const master = ctx.createGain();
            master.gain.value = this.volume * 0.9;
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -20;
            comp.knee.value = 18;
            comp.ratio.value = 3;
            comp.attack.value = 0.008;
            comp.release.value = 0.25;
            master.connect(comp);
            comp.connect(ctx.destination);

            // 混响（程序生成的指数衰减脉冲响应）
            const reverb = ctx.createConvolver();
            reverb.buffer = this._makeImpulse(2.8, 2.6);
            const reverbOut = ctx.createGain();
            reverbOut.gain.value = 0.5;
            reverb.connect(reverbOut);
            reverbOut.connect(master);

            // 延迟（回声）
            const delay = ctx.createDelay(1.0);
            delay.delayTime.value = 0.44;
            const fb = ctx.createGain();
            fb.gain.value = 0.3;
            const fbFilter = ctx.createBiquadFilter();
            fbFilter.type = 'lowpass';
            fbFilter.frequency.value = 2200;
            delay.connect(fbFilter);
            fbFilter.connect(fb);
            fb.connect(delay);
            const delayOut = ctx.createGain();
            delayOut.gain.value = 0.32;
            delay.connect(delayOut);
            delayOut.connect(master);

            // 音乐总线（开关时整体淡入淡出）
            const musicBus = ctx.createGain();
            musicBus.gain.value = 0;
            musicBus.connect(master);

            const sfxBus = ctx.createGain();
            sfxBus.gain.value = 0;
            sfxBus.connect(master);
            const sfxVerb = ctx.createGain();
            sfxVerb.gain.value = 0.22;
            sfxBus.connect(sfxVerb);
            sfxVerb.connect(reverb);

            // Pad 通道
            const padFilter = ctx.createBiquadFilter();
            padFilter.type = 'lowpass';
            padFilter.frequency.value = 1100;
            padFilter.Q.value = 0.5;
            const padOut = ctx.createGain();
            padOut.gain.value = 0.15;
            padFilter.connect(padOut);
            padOut.connect(musicBus);
            const padVerb = ctx.createGain();
            padVerb.gain.value = 0.55;
            padOut.connect(padVerb);
            padVerb.connect(reverb);

            // 拨弦通道
            const pluckBus = ctx.createGain();
            pluckBus.gain.value = 0.9;
            pluckBus.connect(musicBus);
            const pluckDelay = ctx.createGain();
            pluckDelay.gain.value = 0.28;
            pluckBus.connect(pluckDelay);
            pluckDelay.connect(delay);
            const pluckVerb = ctx.createGain();
            pluckVerb.gain.value = 0.3;
            pluckBus.connect(pluckVerb);
            pluckVerb.connect(reverb);

            // 贝斯 / 打击
            const bassBus = ctx.createGain();
            bassBus.gain.value = 0.85;
            bassBus.connect(musicBus);
            const percBus = ctx.createGain();
            percBus.gain.value = 0.5;
            percBus.connect(musicBus);

            // 1.5 秒白噪声，供轻打击与出错音效复用
            const nLen = Math.floor(ctx.sampleRate * 1.5);
            const noiseBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
            const data = noiseBuf.getChannelData(0);
            for (let i = 0; i < nLen; i++) data[i] = Math.random() * 2 - 1;
            this._noise = noiseBuf;

            this.nodes = {
                master, comp, reverb, delay, musicBus, sfxBus, padFilter, padOut, pluckBus, bassBus, percBus
            };
        }

        _makeImpulse(duration, decay) {
            const ctx = this.ctx;
            const rate = ctx.sampleRate;
            const len = Math.floor(rate * duration);
            const buf = ctx.createBuffer(2, len, rate);
            for (let ch = 0; ch < 2; ch++) {
                const d = buf.getChannelData(ch);
                for (let i = 0; i < len; i++) {
                    const t = i / len;
                    d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
                }
            }
            return buf;
        }

        /** 首次用户手势时调用；返回是否成功启动 */
        async enable() {
            if (!this.supported) return false;
            try {
                this._ensure();
                if (this.ctx.state !== 'running') {
                    await this.ctx.resume();
                }
            } catch (err) {
                return false;
            }
            if (this._suspendTimer) {
                clearTimeout(this._suspendTimer);
                this._suspendTimer = null;
            }
            this.enabled = true;
            if (!this.running) this._startMusic();
            return this.ctx.state === 'running';
        }

        disable() {
            this.enabled = false;
            this.running = false;
            if (this.timer) {
                clearInterval(this.timer);
                this.timer = null;
            }
            if (this.ctx && this.nodes) {
                const now = this.ctx.currentTime;
                this.nodes.musicBus.gain.cancelScheduledValues(now);
                this.nodes.musicBus.gain.setTargetAtTime(0, now, 0.08);
                this.nodes.sfxBus.gain.cancelScheduledValues(now);
                this.nodes.sfxBus.gain.setTargetAtTime(0, now, 0.06);
                // 淡出后挂起音频上下文，释放音频设备并省电
                if (this._suspendTimer) clearTimeout(this._suspendTimer);
                this._suspendTimer = setTimeout(() => {
                    this._suspendTimer = null;
                    if (!this.enabled && this.ctx && this.ctx.state === 'running') {
                        this.ctx.suspend().catch(() => {});
                    }
                }, 420);
            }
        }

        setVolume(v) {
            this.volume = clamp(v, 0, 1);
            if (this.ctx && this.nodes) {
                this.nodes.master.gain.setTargetAtTime(this.volume * 0.9, this.ctx.currentTime, 0.03);
            }
        }

        /** 页面切到后台时暂停，回到前台时恢复 */
        setActive(active) {
            if (!this.ctx) return;
            if (!active) {
                if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
            } else if (this.enabled) {
                this.ctx.resume().catch(() => {});
            }
        }

        _startMusic() {
            if (!this.ctx || !this.nodes) return;
            const now = this.ctx.currentTime;
            this.running = true;
            this.stepIndex = 0;
            this.nextStepTime = now + 0.12;
            const bus = this.nodes.musicBus.gain;
            bus.cancelScheduledValues(now);
            bus.setValueAtTime(Math.max(bus.value, 0.0001), now);
            bus.setTargetAtTime(1, now, 0.5);
            const sfx = this.nodes.sfxBus.gain;
            sfx.cancelScheduledValues(now);
            sfx.setValueAtTime(Math.max(sfx.value, 0.0001), now);
            sfx.setTargetAtTime(1, now, 0.2);
            if (this.timer) clearInterval(this.timer);
            this.timer = setInterval(() => this._scheduler(), 60);
        }

        /* ---------- 进度驱动的编曲强度 ---------- */

        /** progress: 0..1 盘面完成度；mistakesLeft: 剩余机会（0..3） */
        setGameState(progress, mistakesLeft = 3) {
            this.targetIntensity = clamp(0.12 + progress * 0.72, 0, 1);
            this.targetTension = clamp((2 - mistakesLeft) / 2, 0, 1) * (mistakesLeft <= 1 ? 1 : 0.55);
        }

        _stepDur() {
            const bpm = this.bpm * (1 - 0.1 * this.tension);
            return 60 / bpm / 2; // 八分音符
        }

        _scheduler() {
            const ctx = this.ctx;
            if (!ctx || !this.running) return;
            if (ctx.state !== 'running') return;
            const horizon = ctx.currentTime + 0.2;
            let guard = 0;
            while (this.nextStepTime < horizon && guard < 32) {
                this._scheduleStep(this.stepIndex, this.nextStepTime);
                this.nextStepTime += this._stepDur();
                this.stepIndex++;
                guard++;
            }
            // 平滑过渡强度与紧张度
            this.intensity += (this.targetIntensity - this.intensity) * 0.06;
            this.tension += (this.targetTension - this.tension) * 0.05;
            const cutoff = (950 + 1250 * this.intensity) * (1 - 0.45 * this.tension);
            this.nodes.padFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.25);
        }

        _scheduleStep(step, t) {
            const bar = Math.floor(step / 8);
            const s = step % 8;
            const chord = CHORDS[bar % 4];
            const stepDur = this._stepDur();

            if (s === 0) {
                this._pad(chord, t, stepDur * 8);
                this._bass(chord.bass, t, 0.95);
            }
            if (s === 4) this._bass(chord.bass, t, 0.55);

            // 旋律拨弦：完成度越高越密集
            const prob = 0.16 + this.intensity * 0.46 - this.tension * 0.06;
            if (s % 2 === 0 || Math.random() < 0.4) {
                if (Math.random() < prob) {
                    const midi = this._pickNote(s === 0 || s === 4);
                    this._pluck(midi, t, 0.1 + Math.random() * 0.08 + this.intensity * 0.05, 0.55);
                }
            }
            // 高完成度时叠加高八度细碎装饰音
            if (this.intensity > 0.6 && s % 2 === 1 && Math.random() < 0.3 * this.intensity) {
                const midi = this._pickNote(false) + 12;
                this._pluck(Math.min(midi, 98), t, 0.05 + Math.random() * 0.04, 0.3);
            }
            // 轻沙锤
            if (this.intensity > 0.32 && (s === 2 || s === 6) && Math.random() < 0.55) {
                this._shaker(t, 0.18 * this.intensity);
            }
        }

        _pickNote(strong) {
            // 强拍偏向和弦根音/五度，弱拍偏向五声音阶色彩音
            const oct = Math.random() < (strong ? 0.3 : 0.62) ? 0 : 1;
            const idx = strong
                ? [0, 3, 2, 4][Math.floor(Math.random() * 4)]
                : Math.floor(Math.random() * PENTA.length);
            return 62 + PENTA[idx] + 12 * oct;
        }

        /* ---------- 乐器合成 ---------- */

        _pad(chord, t, dur) {
            const ctx = this.ctx;
            const voiceLevel = 0.052 + 0.02 * this.intensity;
            const attack = 0.75;
            const release = 1.1;
            const tones = chord.tones.slice();
            if (this.intensity > 0.5) tones.push(chord.tones[2] + 12);
            for (let i = 0; i < tones.length; i++) {
                const f = mtof(tones[i]);
                const voice = ctx.createGain();
                voice.gain.setValueAtTime(0, t);
                voice.gain.linearRampToValueAtTime(voiceLevel * (i === tones.length - 1 ? 0.6 : 1), t + attack);
                voice.gain.setValueAtTime(voiceLevel * (i === tones.length - 1 ? 0.6 : 1), t + dur - 0.5);
                voice.gain.linearRampToValueAtTime(0, t + dur + release);
                voice.connect(this.nodes.padFilter);

                const o1 = ctx.createOscillator();
                o1.type = 'sine';
                o1.frequency.value = f;
                const o2 = ctx.createOscillator();
                o2.type = 'triangle';
                o2.frequency.value = f;
                o2.detune.value = (i % 2 === 0 ? 5 : -6);
                const g2 = ctx.createGain();
                g2.gain.value = 0.45;
                o1.connect(voice);
                o2.connect(g2);
                g2.connect(voice);
                o1.start(t);
                o2.start(t);
                o1.stop(t + dur + release + 0.1);
                o2.stop(t + dur + release + 0.1);
            }
        }

        _bass(midi, t, vel) {
            const ctx = this.ctx;
            const f = mtof(midi);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.3 * vel, t + 0.03);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
            g.connect(this.nodes.bassBus);

            const o = ctx.createOscillator();
            o.type = 'sine';
            o.frequency.value = f;
            const o2 = ctx.createOscillator();
            o2.type = 'triangle';
            o2.frequency.value = f * 2;
            const g2 = ctx.createGain();
            g2.gain.value = 0.12;
            o.connect(g);
            o2.connect(g2);
            g2.connect(g);
            o.start(t);
            o2.start(t);
            o.stop(t + 1.25);
            o2.stop(t + 1.25);
        }

        _pluck(midi, t, vel, dur = 0.5, dest = null) {
            const ctx = this.ctx;
            const f = mtof(midi);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(vel, t + 0.008);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.setValueAtTime(Math.min(5200, f * 6), t);
            lp.frequency.exponentialRampToValueAtTime(Math.max(600, f * 1.8), t + dur * 0.8);
            g.connect(lp);
            lp.connect(dest || this.nodes.pluckBus);

            const o1 = ctx.createOscillator();
            o1.type = 'triangle';
            o1.frequency.value = f;
            const o2 = ctx.createOscillator();
            o2.type = 'sine';
            o2.frequency.value = f * 2.001;
            const g2 = ctx.createGain();
            g2.gain.value = 0.28;
            o1.connect(g);
            o2.connect(g2);
            g2.connect(g);
            o1.start(t);
            o2.start(t);
            o1.stop(t + dur + 0.05);
            o2.stop(t + dur + 0.05);
        }

        _bell(midi, t, vel = 0.22, dur = 1.2, dest = null) {
            const ctx = this.ctx;
            const f = mtof(midi);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(vel, t + 0.006);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            g.connect(dest || this.nodes.sfxBus);

            const partials = [
                [1, 1],
                [2.76, 0.28],
                [5.4, 0.1]
            ];
            for (const [ratio, amp] of partials) {
                const o = ctx.createOscillator();
                o.type = 'sine';
                o.frequency.value = f * ratio;
                const pg = ctx.createGain();
                pg.gain.value = amp;
                o.connect(pg);
                pg.connect(g);
                o.start(t);
                o.stop(t + dur + 0.05);
            }
        }

        _shaker(t, vel) {
            const ctx = this.ctx;
            const src = ctx.createBufferSource();
            src.buffer = this._noise;
            const hp = ctx.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.value = 5200;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(vel, t + 0.006);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
            src.connect(hp);
            hp.connect(g);
            g.connect(this.nodes.percBus);
            src.start(t, Math.random() * 0.8, 0.1);
        }

        _ready() {
            return this.enabled && this.ctx && this.ctx.state === 'running' && this.nodes;
        }

        /* ---------- 互动音效 ---------- */

        /** 正确落子：音符随数字在五声音阶上递进，数字越大音越高 */
        onPlace(value = 1) {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.005;
            const degree = Math.max(0, value - 1);
            const midi = 62 + PENTA[degree % 5] + 12 * Math.min(1, Math.floor(degree / 5));
            this._pluck(midi, t, 0.3, 0.7, this.nodes.sfxBus);
            this._bell(midi + 12, t + 0.01, 0.05, 0.5);
        }

        onNote(on = true) {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.005;
            this._pluck(on ? 86 : 81, t, 0.09, 0.16, this.nodes.sfxBus);
        }

        onErase() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.005;
            this._pluck(57, t, 0.12, 0.2, this.nodes.sfxBus);
        }

        /** 完成一行 / 一列 / 一宫 */
        onLineComplete() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.02;
            [74, 78, 81, 86].forEach((m, i) => {
                this._bell(m, t + i * 0.07, 0.13, 1.0);
                this._pluck(m, t + i * 0.07, 0.14, 0.7, this.nodes.sfxBus);
            });
        }

        onHint() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.01;
            this._bell(81, t, 0.16, 0.9);
            this._bell(86, t + 0.1, 0.16, 1.1);
            this._pluck(86, t + 0.1, 0.12, 0.6, this.nodes.sfxBus);
        }

        onUndo() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.005;
            this._pluck(69, t, 0.14, 0.25, this.nodes.sfxBus);
            this._pluck(64, t + 0.06, 0.1, 0.25, this.nodes.sfxBus);
        }

        onWrong() {
            if (!this._ready()) return;
            const ctx = this.ctx;
            const t = ctx.currentTime + 0.005;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.24, t + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 520;
            g.connect(lp);
            lp.connect(this.nodes.sfxBus);

            const o = ctx.createOscillator();
            o.type = 'sawtooth';
            o.frequency.setValueAtTime(150, t);
            o.frequency.exponentialRampToValueAtTime(72, t + 0.32);
            o.connect(g);
            o.start(t);
            o.stop(t + 0.45);

            const src = ctx.createBufferSource();
            src.buffer = this._noise;
            const nlp = ctx.createBiquadFilter();
            nlp.type = 'lowpass';
            nlp.frequency.value = 240;
            const ng = ctx.createGain();
            ng.gain.setValueAtTime(0.18, t);
            ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
            src.connect(nlp);
            nlp.connect(ng);
            ng.connect(this.nodes.sfxBus);
            src.start(t, Math.random(), 0.2);
        }

        onWin() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.03;
            const seq = [62, 66, 69, 74, 78, 81, 86, 90];
            seq.forEach((m, i) => {
                this._pluck(m, t + i * 0.085, 0.26, 0.9, this.nodes.sfxBus);
                this._bell(m + 12, t + i * 0.085, 0.07, 1.2);
            });
            [74, 78, 81, 86].forEach((m) => this._bell(m, t + 0.78, 0.14, 2.2));
            this._pad(CHORDS[0], t + 0.05, 3.2);
        }

        onLose() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.03;
            const seq = [69, 65, 62, 57];
            seq.forEach((m, i) => {
                this._bell(m, t + i * 0.24, 0.16, 1.6);
                this._pluck(m - 12, t + i * 0.24, 0.16, 1.0, this.nodes.sfxBus);
            });
            this._pad({ bass: 38, tones: [50, 53, 57, 62] }, t + 0.1, 3.0);
        }

        onNewGame() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.02;
            this._bell(74, t, 0.12, 0.9);
            this._bell(81, t + 0.09, 0.12, 1.1);
        }

        onReset() {
            if (!this._ready()) return;
            const t = this.ctx.currentTime + 0.02;
            this._pluck(69, t, 0.16, 0.4, this.nodes.sfxBus);
            this._pluck(62, t + 0.09, 0.16, 0.5, this.nodes.sfxBus);
        }
    }

    global.MusicEngine = MusicEngine;
})(typeof window !== 'undefined' ? window : globalThis);
