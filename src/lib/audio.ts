// Professional Web Audio API Synthesizer for physical card feedback and trump fanfare
let audioCtx: AudioContext | null = null;

function getAudioContext() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

// Generates a quick burst of bandpass-filtered noise simulating card friction sliding
function createCardSlideNoise(ctx: AudioContext, now: number, duration: number, volume: number) {
  const bufferSize = ctx.sampleRate * duration;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  
  // Create raw white noise with an envelope
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseNode = ctx.createBufferSource();
  noiseNode.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1000, now);
  filter.frequency.exponentialRampToValueAtTime(1800, now + duration);
  filter.Q.setValueAtTime(3, now);

  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(volume, now);
  gainNode.gain.exponentialRampToValueAtTime(0.001, now + duration);

  noiseNode.connect(filter);
  filter.connect(gainNode);
  gainNode.connect(ctx.destination);
  noiseNode.start(now);
}

// Simulate physical card flick/snap landing on felt/wood table
export function playCardSound() {
  try {
    const ctx = getAudioContext();
    const now = ctx.currentTime;

    // 1. Friction card slip sound
    createCardSlideNoise(ctx, now, 0.14, 0.08);

    // 2. Short organic wood/felt tap
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now + 0.02);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.08);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(450, now);

    gainNode.gain.setValueAtTime(0.18, now + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(now + 0.02);
    osc.stop(now + 0.1);
  } catch (e) {
    // Ignore audio errors
  }
}

// Realistic multi-pass deck riffle shuffling sound
export function playShuffleSound() {
  try {
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    
    // Simulate 14 quick sequential card flips as cards interlace (riffle)
    for (let i = 0; i < 15; i++) {
      const time = now + i * 0.06;
      const duration = 0.05 + Math.random() * 0.03;
      const pitch = 1200 + Math.random() * 600;
      
      // Card friction noise
      createCardSlideNoise(ctx, time, duration, 0.04);
      
      // Card drop tap
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitch * 0.1, time + 0.01);
      
      gain.gain.setValueAtTime(0.03, time + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time + 0.01);
      osc.stop(time + duration);
    }
  } catch (e) {
    // Ignore
  }
}

// Premium orchestral fanfare for victory
export function playVictorySound() {
  try {
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    const notes = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99]; // C4, E4, G4, C5, E5, G5

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const gain = ctx.createGain();
      const time = now + idx * 0.12;

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, time);

      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq / 2, time);

      gain.gain.setValueAtTime(0.12, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.4);

      osc.connect(gain);
      sub.connect(gain);
      gain.connect(ctx.destination);

      osc.start(time);
      sub.start(time);
      osc.stop(time + 0.4);
      sub.stop(time + 0.4);
    });
  } catch (e) {
    // Ignore
  }
}

// Deep, solemn defeat sound
export function playDefeatSound() {
  try {
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    const notes = [293.66, 277.18, 261.63, 196.00]; // D, C#, C, G

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const time = now + idx * 0.18;

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);

      gain.gain.setValueAtTime(0.08, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.6);

      // Low pass to make it dark and muddy
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(400, time);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(ctx.destination);

      osc.start(time);
      osc.stop(time + 0.6);
    });
  } catch (e) {
    // Ignore
  }
}

// Trump Reveal fanfare (Trumpet fanfare)
export function playTrumpRevealSound() {
  try {
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    
    const notes = [349.23, 440.00, 523.25, 698.46]; // F4, A4, C5, F5
    notes.forEach((freq, idx) => {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      const time = now + idx * 0.1;

      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq, time);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 1.01, time); // Detuned for rich brass/chorus effect

      gain.gain.setValueAtTime(0.07, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.5);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1200, time);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + 0.5);
      osc2.stop(time + 0.5);
    });
  } catch (e) {
    // Ignore
  }
}
