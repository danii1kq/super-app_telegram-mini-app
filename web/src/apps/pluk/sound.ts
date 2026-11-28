/**
 * Pluk's sound.
 *
 * Three short sounds, all synthesised so the app ships no audio files: a splash
 * when food meets the water, a plop when a fish takes a flake, and a chime when
 * something new opens. Each is built from two or three layers, because a single
 * oscillator is a test tone, not a sound: the splash is filtered noise with a
 * low body under it, the plop is a fast pitch drop with a click on top, and the
 * chime is two bells a fifth apart.
 *
 * Every sound randomises its pitch slightly, so feeding ten times in a row does
 * not sound like a machine gun of identical beeps.
 */

export type Sound = {
  /** Must be called from a user gesture before anything can play. */
  unlock: () => void;
  /** Resume an existing unlocked context after Telegram activation. */
  resume: () => void;
  /** Food hitting the surface. */
  splash: () => void;
  /** A fish taking a flake. */
  plop: () => void;
  /** Something new unlocked. */
  chime: () => void;
  /** Stop all current voices and suspend audio while the app is inactive. */
  suspend: () => void;
  /** Release the audio context. */
  close: () => void;
};

const rand = (low: number, high: number) => low + Math.random() * (high - low);

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let suspended = false;
  const voices = new Set<AudioScheduledSourceNode>();

  function voice<T extends AudioScheduledSourceNode>(source: T, stopAt: number): T {
    voices.add(source);
    source.onended = () => { voices.delete(source); };
    source.stop(stopAt);
    return source;
  }

  function ensure(): AudioContext | null {
    if (suspended || typeof window === 'undefined' || !window.AudioContext) return null;
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.42;
      master.connect(ctx.destination);

      // Half a second of white noise, reused by every splash.
      const frames = Math.max(1, Math.floor(ctx.sampleRate * 0.5));
      noise = ctx.createBuffer(1, frames, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  }

  function envelope(gain: GainNode, at: number, peak: number, attack: number, decay: number) {
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  }

  return {
    unlock() {
      suspended = false;
      ensure();
    },

    resume() {
      suspended = false;
      // Activation is not a user gesture: only reuse a context that feeding or
      // the sound toggle already unlocked, never allocate one in the background.
      if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
    },

    /**
     * Splash: a band of noise sweeping down, with a low sine thump underneath.
     * The noise is the water, the thump is the mass of the drop.
     */
    splash() {
      const audio = ensure();
      if (!audio || !master || !noise) return;
      const at = audio.currentTime;

      const source = audio.createBufferSource();
      source.buffer = noise;
      const band = audio.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 1.1;
      band.frequency.setValueAtTime(rand(1500, 2400), at);
      band.frequency.exponentialRampToValueAtTime(rand(420, 700), at + 0.16);

      const body = audio.createGain();
      envelope(body, at, 0.5, 0.006, 0.2);

      source.connect(band).connect(body).connect(master);
      source.start(at);
      voice(source, at + 0.26);

      const thump = audio.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(rand(150, 200), at);
      thump.frequency.exponentialRampToValueAtTime(rand(70, 95), at + 0.12);
      const thumpGain = audio.createGain();
      envelope(thumpGain, at, 0.22, 0.004, 0.14);
      thump.connect(thumpGain).connect(master);
      thump.start(at);
      voice(thump, at + 0.2);
    },

    /**
     * Plop: a short pitch drop with a tiny click on the front. The drop is the
     * fish's mouth closing, the click is the flake snapping.
     */
    plop() {
      const audio = ensure();
      if (!audio || !master) return;
      const at = audio.currentTime;
      const base = rand(360, 520);

      const tone = audio.createOscillator();
      tone.type = 'sine';
      tone.frequency.setValueAtTime(base, at);
      tone.frequency.exponentialRampToValueAtTime(base * 0.42, at + 0.09);
      const toneGain = audio.createGain();
      envelope(toneGain, at, 0.3, 0.004, 0.11);
      tone.connect(toneGain).connect(master);
      tone.start(at);
      voice(tone, at + 0.16);

      // A second, quieter voice an octave up gives the plop a wet edge.
      const sparkle = audio.createOscillator();
      sparkle.type = 'triangle';
      sparkle.frequency.setValueAtTime(base * 2.1, at);
      const sparkleGain = audio.createGain();
      envelope(sparkleGain, at, 0.09, 0.002, 0.05);
      sparkle.connect(sparkleGain).connect(master);
      sparkle.start(at);
      voice(sparkle, at + 0.08);
    },

    /**
     * Chime: two bells a fifth apart, the second arriving a beat later. This is
     * the sound for a milestone, so it is the only one that rings out.
     */
    chime() {
      const audio = ensure();
      if (!audio || !master) return;
      const at = audio.currentTime;
      const root = rand(620, 700);

      for (const [index, ratio] of [1, 1.5].entries()) {
        const bell = audio.createOscillator();
        bell.type = 'sine';
        bell.frequency.setValueAtTime(root * ratio, at + index * 0.09);
        const gain = audio.createGain();
        envelope(gain, at + index * 0.09, index === 0 ? 0.26 : 0.2, 0.01, 0.55);
        bell.connect(gain).connect(master);
        bell.start(at + index * 0.09);
        voice(bell, at + index * 0.09 + 0.66);
      }
    },

    suspend() {
      suspended = true;
      for (const source of voices) {
        try { source.stop(); } catch { /* The voice may already have ended. */ }
      }
      voices.clear();
      if (ctx?.state === 'running') void ctx.suspend().catch(() => {});
    },

    close() {
      suspended = true;
      for (const source of voices) {
        try { source.stop(); } catch { /* The voice may already have ended. */ }
      }
      voices.clear();
      void ctx?.close().catch(() => {});
      ctx = null;
      master = null;
      noise = null;
    },
  };
}
