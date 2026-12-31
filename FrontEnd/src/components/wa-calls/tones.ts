// Schedule each phrase on the audio clock so background timer jitter cannot split notes.
export function startTone(context: AudioContext, incoming: boolean, until?: number) {
  const bus = context.createGain();
  bus.gain.value = incoming ? 0.105 : 0.065;
  bus.connect(context.destination);
  if (until && Number.isFinite(until)) {
    bus.gain.setValueAtTime(0, context.currentTime + Math.max(0, until - Date.now()) / 1000);
  }
  const phrase = incoming
    ? [
        [0, 523, 0.48],
        [0.19, 659, 0.55],
        [0.44, 988, 0.65],
        [0.85, 880, 0.48],
        [1.08, 659, 0.8],
      ]
    : [[0, 425, 1]];
  function play() {
    const now = context.currentTime;
    for (const [offset, frequency, length] of phrase) {
      const at = now + offset;
      const wave = context.createOscillator();
      const envelope = context.createGain();
      wave.frequency.value = frequency;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(1, at + 0.025);
      if (!incoming) envelope.gain.setValueAtTime(1, at + length - 0.04);
      envelope.gain.exponentialRampToValueAtTime(0.001, at + length);
      wave.connect(envelope).connect(bus);
      wave.start(at);
      wave.stop(at + length);
    }
  }
  play();
  const timer = window.setInterval(play, incoming ? 3400 : 4000);
  return () => {
    window.clearInterval(timer);
    bus.disconnect();
  };
}
