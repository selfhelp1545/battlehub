import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';

// ==========================================
// 1. OUTGOING CALL: TELECOM RINGBACK TONE ("Tring... Tring...")
// Standard Telecom Dial Tone (425Hz / 400Hz+450Hz sine wave)
// ==========================================
let globalRingbackInterval = null;
let globalRingbackAudioCtx = null;
let isRingbackActive = false;

function startTelecomRingbackSynthesizer() {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  try {
    if (globalRingbackAudioCtx) {
      try { globalRingbackAudioCtx.close(); } catch (_) {}
      globalRingbackAudioCtx = null;
    }

    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    globalRingbackAudioCtx = audioCtx;

    // Dual-frequency telecom oscillator (400Hz + 450Hz creates the authentic telephone ringback beat)
    const osc1 = audioCtx.createOscillator();
    const osc2 = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc1.type = 'sine';
    osc1.frequency.value = 425; // Standard international telecom ringback frequency
    osc2.type = 'sine';
    osc2.frequency.value = 400; // Sub-harmonic for warm, pleasant telephone dial tone

    const masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0, audioCtx.currentTime);

    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.gain.value = 0.12; // Comfortable, soft telephone volume (never ear-piercing)
    gainNode.connect(masterGain);
    masterGain.connect(audioCtx.destination);

    // Standard Telecom Cadence: 1.0s ON -> 2.5s PAUSE -> 1.0s ON
    const playBurst = () => {
      if (!globalRingbackAudioCtx || !isRingbackActive) return;
      try {
        if (audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
        const now = audioCtx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(0, now);
        masterGain.gain.linearRampToValueAtTime(1.0, now + 0.05);
        masterGain.gain.setValueAtTime(1.0, now + 1.0);
        masterGain.gain.linearRampToValueAtTime(0, now + 1.08);
      } catch (_) {}
    };

    osc1.start();
    osc2.start();
    playBurst();

    globalRingbackInterval = setInterval(playBurst, 3500);
  } catch (e) {
    console.warn('[Ringback] Synthesizer failed:', e);
  }
}

export function playOutgoingRingback() {
  if (isRingbackActive) return;
  isRingbackActive = true;
  startTelecomRingbackSynthesizer();
}

export function stopOutgoingRingback() {
  isRingbackActive = false;
  if (globalRingbackInterval) {
    clearInterval(globalRingbackInterval);
    globalRingbackInterval = null;
  }
  if (globalRingbackAudioCtx) {
    try {
      globalRingbackAudioCtx.close().catch(() => {});
    } catch (_) {}
    globalRingbackAudioCtx = null;
  }
}

export function useCallerRingback() {
  return { 
    startRingback: playOutgoingRingback, 
    stopRingback: stopOutgoingRingback 
  };
}

export function CallerAudioRingback() {
  const { startRingback, stopRingback } = useCallerRingback();
  useEffect(() => {
    startRingback();
    return () => stopRingback();
  }, []);
  return null;
}

// ==========================================
// 2. INCOMING CALL: LOUD MUSICAL RINGTONE + VIBRATION
// Plays /ringtone.mp3 at full volume with physical vibration
// ==========================================
let activeIncomingAudio = null;
let incomingVibrateInterval = null;
let incomingFallbackCtx = null;
let incomingFallbackTimeout = null;

export function playIncomingCallRingtone() {
  stopIncomingCallRingtone();

  // Industry Standard (WhatsApp/Telegram): On Native Android, the native CallNotificationManager &
  // Foreground Service already plays the phone's default ringtone on STREAM_RING with hardware audio focus.
  // Suppress HTML5 Audio on native devices to prevent double-ringing / echo glitches!
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    return;
  }

  // 1. Audio Playback (HTML5 Audio: For Web & SaaS Browsers)
  try {
    const audio = new Audio('/ringtone.mp3');
    audio.loop = true;
    audio.volume = 1.0;
    activeIncomingAudio = audio;

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn('[Ringtone] /ringtone.mp3 failed, trying fallback path:', err);
        const fallbackAudio = new Audio('/sounds/ringtone.mp3');
        fallbackAudio.loop = true;
        fallbackAudio.volume = 1.0;
        fallbackAudio.play().then(() => {
          activeIncomingAudio = fallbackAudio;
        }).catch(() => {
          startIncomingFallbackOscillator();
        });
      });
    }
  } catch (e) {
    console.warn('[Ringtone] HTML5 Audio constructor failed:', e);
    startIncomingFallbackOscillator();
  }

  // 2. Device Vibration Loop
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([1000, 800, 1000, 800]);
      if (incomingVibrateInterval) clearInterval(incomingVibrateInterval);
      incomingVibrateInterval = setInterval(() => {
        if (navigator.vibrate) {
          navigator.vibrate([1000, 800, 1000, 800]);
        }
      }, 3600);
    }
  } catch (_) {}
}

function startIncomingFallbackOscillator() {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || incomingFallbackCtx) return;

  try {
    const audioCtx = new AudioCtx();
    incomingFallbackCtx = audioCtx;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'triangle';
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    const ringStep = () => {
      if (!incomingFallbackCtx) return;
      try {
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
        let t = audioCtx.currentTime;
        gain.gain.setValueAtTime(0, t);
        gain.gain.setValueAtTime(0.4, t + 0.02);

        for (let j = 0; j < 8; j++) {
          osc.frequency.setValueAtTime(880, t);
          t += 0.06;
          osc.frequency.setValueAtTime(659, t);
          t += 0.06;
        }
        gain.gain.setValueAtTime(0, t);
        incomingFallbackTimeout = setTimeout(ringStep, 2200);
      } catch (_) {}
    };

    osc.start();
    ringStep();
  } catch (_) {}
}

export function stopIncomingCallRingtone() {
  if (activeIncomingAudio) {
    try {
      activeIncomingAudio.pause();
      activeIncomingAudio.currentTime = 0;
    } catch (_) {}
    activeIncomingAudio = null;
  }

  if (incomingVibrateInterval) {
    clearInterval(incomingVibrateInterval);
    incomingVibrateInterval = null;
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(0);
    }
  } catch (_) {}

  if (incomingFallbackTimeout) {
    clearTimeout(incomingFallbackTimeout);
    incomingFallbackTimeout = null;
  }
  if (incomingFallbackCtx) {
    try {
      incomingFallbackCtx.close().catch(() => {});
    } catch (_) {}
    incomingFallbackCtx = null;
  }

  // Guaranteed 0ms Native Teardown on Android/iOS
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    try {
      import('@/lib/CallContext').then(({ getNativeCall }) => {
        getNativeCall?.()?.stopRingtone?.().catch?.(() => {});
      }).catch(() => {});
    } catch (_) {}
  }
}

export function useIncomingRingtone() {
  return {
    startRingtone: playIncomingCallRingtone,
    stopRingtone: stopIncomingCallRingtone
  };
}

export function IncomingAudioRing() {
  const { startRingtone, stopRingtone } = useIncomingRingtone();
  useEffect(() => {
    startRingtone();
    return () => stopRingtone();
  }, []);
  return null;
}

// ==========================================
// 3. DECLINED / BUSY TONE (3 Short Beeps)
// ==========================================
export function playDeclinedTone() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const playBeep = (delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 425;
      osc.type = 'sine';
      osc.connect(gain);
      gain.connect(ctx.destination);
      const t = ctx.currentTime + delay;
      gain.gain.setValueAtTime(0.3, t);
      gain.gain.setValueAtTime(0, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.18);
    };
    playBeep(0);
    playBeep(0.32);
    playBeep(0.64);
    setTimeout(() => { ctx.close().catch(() => {}); }, 1200);
  } catch (_) {}
}
