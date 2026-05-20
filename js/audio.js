// Tiny WebAudio-based sound-effects module. All sounds are synthesized
// in code from oscillators - no external assets, no network. The
// AudioContext is created lazily on the first user gesture (e.g. when
// the player presses SPACE) so browsers do not block playback. If
// WebAudio is unavailable for any reason, every call becomes a no-op.

export class SoundFX {
  constructor() {
    /** @type {AudioContext|null} */
    this._ctx = null;
    this._enabled = true;
    this._chompToggle = false;

    // Construct the AudioContext from the FIRST user-gesture event
    // (keydown / pointerdown / touchstart). Some browsers - notably
    // Safari and iOS - reject a context that wasn't constructed during
    // a real user-gesture frame, so we cannot wait until the next rAF
    // tick to call init(). The handler runs synchronously inside the
    // gesture and removes itself afterwards.
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const events = ['keydown', 'pointerdown', 'touchstart'];
      const handler = () => {
        this.init();
        if (this._ctx && this._ctx.state === 'suspended') {
          try { this._ctx.resume(); } catch (_e) { /* ignore */ }
        }
        for (const ev of events) {
          try { window.removeEventListener(ev, handler); } catch (_e) { /* ignore */ }
        }
      };
      for (const ev of events) {
        try { window.addEventListener(ev, handler); } catch (_e) { /* ignore */ }
      }
    }
  }

  /**
   * Lazy-initialize the AudioContext. Safe to call repeatedly.
   * Must be invoked from a user-gesture handler the first time.
   */
  init() {
    if (this._ctx || !this._enabled) return;
    const AC = (typeof window !== 'undefined') &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AC) {
      this._enabled = false;
      return;
    }
    try {
      this._ctx = new AC();
    } catch (_e) {
      this._enabled = false;
    }
  }

  /**
   * Play a named sound effect.
   * @param {'chomp'|'power'|'eatGhost'|'death'|'start'} name
   */
  play(name) {
    if (!this._enabled || !this._ctx) return;
    if (this._ctx.state === 'suspended') {
      // Best-effort resume; ignore the promise.
      try { this._ctx.resume(); } catch (_e) { /* ignore */ }
    }
    const t = this._ctx.currentTime;
    switch (name) {
      case 'chomp': {
        // Alternate two pitches so chained chomps sound like the classic "waka-waka".
        const f = this._chompToggle ? 520 : 360;
        this._chompToggle = !this._chompToggle;
        this._blip(t, 'square', f, 0.05, 0.08);
        break;
      }
      case 'power':
        this._sweep(t, 'square', 220, 660, 0.28, 0.12);
        break;
      case 'eatGhost':
        this._sweep(t, 'sawtooth', 880, 110, 0.35, 0.18);
        break;
      case 'death':
        this._sweep(t, 'sine', 660, 60, 1.2, 0.22);
        this._sweep(t + 0.15, 'square', 440, 40, 0.9, 0.12);
        break;
      case 'start':
        this._arp(t, [392, 523, 659, 784], 0.09, 0.16);
        break;
      default:
        break;
    }
  }

  /**
   * Single short oscillator blip with an exponential gain decay.
   * @param {number} t   start time (seconds, AudioContext)
   * @param {OscillatorType} type
   * @param {number} freq
   * @param {number} dur
   * @param {number} vol
   */
  _blip(t, type, freq, dur, vol) {
    const ctx = this._ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /**
   * Pitch-sweeping oscillator with an exponential gain decay.
   * @param {number} t
   * @param {OscillatorType} type
   * @param {number} fStart
   * @param {number} fEnd
   * @param {number} dur
   * @param {number} vol
   */
  _sweep(t, type, fStart, fEnd, dur, vol) {
    const ctx = this._ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(fStart, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /**
   * Schedule a series of equal-duration blips - a tiny arpeggio.
   * @param {number} t
   * @param {number[]} freqs
   * @param {number} step
   * @param {number} vol
   */
  _arp(t, freqs, step, vol) {
    for (let i = 0; i < freqs.length; i++) {
      this._blip(t + i * step, 'square', freqs[i], step * 0.9, vol);
    }
  }
}
