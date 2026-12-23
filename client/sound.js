// A handful of synthesized blips; no audio files.
let audio;

function blip(type, from, to, seconds, volume) {
  // Browsers keep sound off until the first click or key press. Anything
  // scheduled before that would pile up and play all at once.
  if (navigator.userActivation?.hasBeenActive === false) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + seconds);
  } catch { /* sound is optional */ }
}

export const beep = (high) => blip('square', high ? 880 : 440, high ? 880 : 440, 0.12, 0.04);

export function playEvents(events) {
  for (const e of events) {
    if (e.type === 'fire') blip('square', 900, 200, 0.12, 0.04);
    if (e.type === 'explosion') blip('sawtooth', 1120 / e.radius, 35, 0.15 + e.radius / 50, 0.1);
    if (e.type === 'pickup') blip('triangle', 330, 1320, 0.25, 0.12);
    if (e.type === 'death') blip('square', 400, 40, 0.7, 0.08);
  }
}
