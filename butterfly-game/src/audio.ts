import type { InsectType } from './config';

// All sound is generated in code with the Web Audio API, so there are no audio files to load.

const midi = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
// Magical theme in E minor: Em - C - G - D, 16 eighth-notes per chord (8 bars loop)
const PADS = [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]];
const BASS = [40, 36, 43, 38];
const MELODY = [ // 0 = rest
  [71, 0, 76, 0, 79, 0, 78, 76, 74, 0, 71, 0, 0, 0, 0, 0],
  [72, 0, 76, 0, 79, 0, 84, 0, 83, 0, 79, 0, 76, 0, 0, 0],
  [71, 0, 74, 0, 79, 0, 78, 74, 76, 0, 74, 0, 71, 0, 0, 0],
  [69, 0, 74, 0, 78, 0, 81, 0, 79, 0, 78, 0, 74, 0, 71, 0],
];
const SPARKLES = [88, 91, 93, 95, 98]; // E minor pentatonic, very high
const BPM_PER_LEVEL = [84, 96, 108]; // music speeds up with each level

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private sfx: GainNode | null = null;
  private ambient: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private tickTimer: number | null = null;
  private birdTimer: number | null = null;
  private step = 0;
  private tickSec = 0.3;
  private muted = false;
  private volume = 0.8; // 0..1, set on the title screen
  private lastSwoosh = 0;

  /** Call from a user gesture (button press / click). Safe to call many times. */
  init() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(ctx.destination);

    this.music = ctx.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.master);
    // soft echo on the music
    const delay = ctx.createDelay();
    delay.delayTime.value = 0.375;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.3;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.music.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(this.master);

    // big hall reverb for a dreamy sound
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.8);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    }
    conv.buffer = impulse;
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.6;
    conv.connect(reverbOut);
    reverbOut.connect(this.master);
    this.music.connect(conv);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    const sfxSend = ctx.createGain();
    sfxSend.gain.value = 0.3;
    this.sfx.connect(sfxSend);
    sfxSend.connect(conv);

    this.ambient = ctx.createGain();
    this.ambient.gain.value = 0;
    this.ambient.connect(this.master);

    // 2 s of white noise, reused for wind, swooshes and shakers
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Overall volume, 0 (silent) to 1 (full) */
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.ctx && this.master && !this.muted) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  /** Short beep so you can hear the new volume */
  volumePreview() {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    this.tone(midi(79), ctx.currentTime, 0.18, 'triangle', 0.22, this.sfx);
  }

  // ---------- low-level helpers ----------
  private tone(freq: number, when: number, dur: number, type: OscillatorType, vol: number,
               dest: AudioNode, slideTo?: number, attack = 0.01) {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, when);
    if (slideTo !== undefined) o.frequency.exponentialRampToValueAtTime(slideTo, when + dur);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vol, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g);
    g.connect(dest);
    o.start(when);
    o.stop(when + dur + 0.05);
  }

  private noiseBurst(when: number, dur: number, freq: number, q: number, vol: number,
                     type: BiquadFilterType, dest: AudioNode, sweepTo?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, when);
    if (sweepTo !== undefined) f.frequency.exponentialRampToValueAtTime(sweepTo, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vol, when + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest);
    src.start(when, Math.random());
    src.stop(when + dur + 0.05);
  }

  private arpeggio(notes: number[], spacing: number, type: OscillatorType, vol: number, dur: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const t = ctx.currentTime;
    notes.forEach((n, i) => {
      this.tone(midi(n), t + i * spacing, dur, type, vol, this.sfx!);
      this.tone(midi(n + 12), t + i * spacing, dur * 0.7, 'sine', vol * 0.4, this.sfx!);
    });
  }

  // ---------- music + ambience ----------
  startMusic(level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.music || !this.ambient) return;
    this.stopTimers();
    const bpm = BPM_PER_LEVEL[Math.min(level, BPM_PER_LEVEL.length - 1)];
    this.tickSec = 60 / bpm / 2; // eighth notes
    this.step = 0;
    this.music.gain.setTargetAtTime(0.4, ctx.currentTime, 0.3);
    this.ambient.gain.setTargetAtTime(1, ctx.currentTime, 0.5);
    this.startWind();
    this.musicTick();
    this.tickTimer = window.setInterval(() => this.musicTick(), this.tickSec * 1000);
    this.scheduleBird();
  }

  stopMusic() {
    const ctx = this.ctx;
    this.stopTimers();
    if (!ctx || !this.music || !this.ambient) return;
    this.music.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    this.ambient.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  }

  private stopTimers() {
    if (this.tickTimer !== null) window.clearInterval(this.tickTimer);
    if (this.birdTimer !== null) window.clearTimeout(this.birdTimer);
    this.tickTimer = null;
    this.birdTimer = null;
  }

  // soft bell / celesta sound
  private bell(freq: number, when: number, dur: number, vol: number, dest: AudioNode) {
    this.tone(freq, when, dur, 'sine', vol, dest);
    this.tone(freq * 2, when, dur * 0.6, 'sine', vol * 0.35, dest);
    this.tone(freq * 3.01, when, dur * 0.25, 'sine', vol * 0.12, dest);
  }

  private musicTick() {
    const ctx = this.ctx;
    const music = this.music;
    if (!ctx || !music) return;
    const t = ctx.currentTime + 0.05;
    const s = this.step;
    const seg = Math.floor(s / 16) % PADS.length;
    const pad = PADS[seg];
    const pos = s % 16;

    if (pos === 0) { // lush pad: two slightly detuned voices per note
      for (const n of pad) {
        this.tone(midi(n), t, this.tickSec * 16, 'triangle', 0.07, music, undefined, 1.5);
        this.tone(midi(n) * 1.004, t, this.tickSec * 16, 'sine', 0.06, music, undefined, 1.5);
      }
    }
    if (pos % 8 === 0) this.tone(midi(BASS[seg]), t, this.tickSec * 7, 'sine', 0.22, music, undefined, 0.05);

    // harp-like arpeggio running underneath
    const arp = pad[[0, 1, 2, 1][s % 4]] + 12 + (s % 8 === 7 ? 12 : 0);
    this.bell(midi(arp), t, this.tickSec * 3, 0.05, music);

    // the main theme (same every loop), then random sparkles on top
    const note = MELODY[seg][pos];
    if (note > 0) this.bell(midi(note), t, this.tickSec * 4, 0.15, music);
    if (Math.random() < 0.16) {
      this.bell(midi(SPARKLES[Math.floor(Math.random() * SPARKLES.length)]), t, this.tickSec * 3, 0.06, music);
    }
    this.step++;
  }

  private startWind() {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.ambient || this.windSource) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 450;
    const g = ctx.createGain();
    g.gain.value = 0.07;
    src.connect(f);
    f.connect(g);
    g.connect(this.ambient);
    src.start();
    this.windSource = src;
  }

  private scheduleBird() {
    this.birdTimer = window.setTimeout(() => {
      const ctx = this.ctx;
      if (ctx && this.ambient) {
        const base = 2200 + Math.random() * 1500;
        const count = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
          this.tone(base + i * 150, ctx.currentTime + i * 0.1, 0.08, 'sine', 0.05, this.ambient, base * 1.35);
        }
      }
      this.scheduleBird();
    }, 1500 + Math.random() * 4500);
  }

  // ---------- sound effects ----------
  playCatch(type: InsectType) {
    const ctx = this.ctx;
    const sfx = this.sfx;
    if (!ctx || !sfx) return;
    const t = ctx.currentTime;
    switch (type) {
      case 'gold':
        this.arpeggio([84, 88, 91, 96], 0.06, 'sine', 0.22, 0.5);
        this.noiseBurst(t, 0.3, 6000, 1, 0.05, 'highpass', sfx);
        break;
      case 'silver': this.arpeggio([79, 83, 88], 0.07, 'sine', 0.22, 0.4); break;
      case 'bronze': this.arpeggio([76, 81], 0.08, 'sine', 0.22, 0.3); break;
      case 'dragonfly': // time bonus
      case 'firefly':
        this.arpeggio([72, 79, 84], 0.05, 'square', 0.1, 0.18);
        this.tone(midi(96), t + 0.15, 0.25, 'sine', 0.15, sfx);
        break;
      case 'wasp': // angry buzz
      case 'redwasp':
        this.tone(260, t, 0.45, 'sawtooth', 0.18, sfx, 90);
        this.noiseBurst(t, 0.45, 400, 4, 0.2, 'bandpass', sfx, 150);
        break;
      case 'fly':
      case 'brownfly':
        this.tone(190, t, 0.6, 'square', 0.16, sfx, 50);
        this.noiseBurst(t, 0.4, 250, 3, 0.12, 'bandpass', sfx, 100);
        break;
      case 'elf':
        this.arpeggio([72, 76, 79, 84, 88, 91, 96], 0.07, 'triangle', 0.18, 0.6);
        this.noiseBurst(t, 0.8, 5000, 1, 0.06, 'highpass', sfx);
        break;
    }
  }

  fanfare(finalLevel: boolean) {
    if (finalLevel) {
      this.arpeggio([72, 72, 72, 79, 76, 79, 84, 88, 91, 96], 0.13, 'triangle', 0.2, 0.7);
    } else {
      this.arpeggio([72, 76, 79, 84], 0.13, 'triangle', 0.2, 0.7);
    }
  }

  lose() { this.arpeggio([57, 53, 50, 45], 0.25, 'triangle', 0.2, 0.6); }

  start() { this.arpeggio([72, 79], 0.1, 'triangle', 0.18, 0.3); }

  /** Countdown beep: 3, 2, 1 get a short beep, 0 ("Start!") a higher, longer one */
  countdown(n: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    if (n > 0) this.tone(midi(76), ctx.currentTime, 0.2, 'triangle', 0.22, this.sfx);
    else this.arpeggio([84, 88, 91], 0.06, 'triangle', 0.2, 0.5);
  }

  /** Countdown blip for the last seconds */
  tick(secondsLeft: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    this.tone(secondsLeft <= 3 ? 1100 : 800, ctx.currentTime, 0.07, 'sine', 0.12, this.sfx);
  }

  /** Whoosh while swinging the net quickly (speed in m/s) */
  swoosh(speed: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || speed < 1.5) return;
    if (ctx.currentTime - this.lastSwoosh < 0.25) return;
    this.lastSwoosh = ctx.currentTime;
    const vol = Math.min(0.22, (speed - 1.5) * 0.04);
    this.noiseBurst(ctx.currentTime, 0.28, 500, 1.2, vol, 'bandpass', this.sfx, 1800);
  }
}
