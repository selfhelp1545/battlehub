// BattleHub Custom Audio Engine for Chat
// 100% Free, zero-dependency, ultra-low latency Web Audio synthesizer
// Pre-warmed singleton AudioContext with user-gesture auto-unlock

let globalAudioCtx = null;

const getAudioContext = () => {
  if (typeof window === 'undefined') return null;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return null;
  if (!globalAudioCtx || globalAudioCtx.state === 'closed') {
    globalAudioCtx = new AudioContext();
  }
  if (globalAudioCtx.state === 'suspended') {
    globalAudioCtx.resume().catch(() => {});
  }
  return globalAudioCtx;
};

if (typeof window !== 'undefined') {
  const unlockAudio = () => {
    if (globalAudioCtx && globalAudioCtx.state === 'suspended') {
      globalAudioCtx.resume().catch(() => {});
    } else if (!globalAudioCtx) {
      getAudioContext();
    }
  };
  window.addEventListener('click', unlockAudio, { passive: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
}

export const playChatSound = (type = 'send') => {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const play = () => {
      try {
        const t = ctx.currentTime;
        if (type === 'send') {
          // BattleHub Signature Send Pop: Crisp, energetic, modern gaming message pop
          // Dual frequency: 540Hz jumping cleanly to 820Hz with a quick subtle harmonic
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const gain = ctx.createGain();

          osc1.type = 'sine';
          osc1.frequency.setValueAtTime(540, t);
          osc1.frequency.exponentialRampToValueAtTime(820, t + 0.04);

          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(1080, t);
          osc2.frequency.exponentialRampToValueAtTime(1640, t + 0.04);

          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(0.32, t + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(ctx.destination);

          osc1.start(t);
          osc2.start(t);
          osc1.stop(t + 0.08);
          osc2.stop(t + 0.08);
        } else if (type === 'receive') {
          // BattleHub Crystal Bell Chime: Dual-tone harmonic chime
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const gain = ctx.createGain();

          osc1.type = 'sine';
          osc1.frequency.setValueAtTime(880, t); // A5
          osc1.frequency.setValueAtTime(1318.5, t + 0.07); // E6

          osc2.type = 'sine';
          osc2.frequency.setValueAtTime(1760, t + 0.07); // A6 overtone

          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(0.28, t + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(ctx.destination);

          osc1.start(t);
          osc2.start(t + 0.07);
          osc1.stop(t + 0.28);
          osc2.stop(t + 0.28);
        }
      } catch (err) {
        console.warn('Audio playback error:', err);
      }
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(play).catch(play);
    } else {
      play();
    }
  } catch (e) {
    console.warn('playChatSound error:', e);
  }
};

if (typeof window !== 'undefined') {
  window.playChatSound = playChatSound;
}

export default playChatSound;
