import { useSyncExternalStore } from 'react';
import { useAppStore } from '../../store/useAppStore';

export type AmbientTrackId = 'brown' | 'pink' | 'rain' | 'focus-hum';

export interface AmbientTrackPreset {
  id: AmbientTrackId;
  label: string;
  subtitle: string;
  badge: string;
  accentHex: string;
}

export const AMBIENT_TRACK_PRESETS: readonly AmbientTrackPreset[] = [
  {
    id: 'brown',
    label: 'Brown Noise',
    subtitle: 'Deep low-frequency rumble for blocking chatter',
    badge: 'Warm',
    accentHex: '#f43f5e',
  },
  {
    id: 'pink',
    label: 'Pink Noise',
    subtitle: 'Balanced waterfall spectrum for steady reading',
    badge: 'Balanced',
    accentHex: '#0ea5e9',
  },
  {
    id: 'rain',
    label: 'Steady Rain',
    subtitle: 'Softly modulated rainfall synthesized offline',
    badge: 'Calm',
    accentHex: '#10b981',
  },
  {
    id: 'focus-hum',
    label: 'Alpha Drone',
    subtitle: 'Gentle 136Hz + 140Hz harmonic hum for deep focus',
    badge: 'Tonal',
    accentHex: '#8b5cf6',
  },
] as const;

export interface AmbientAudioSnapshot {
  isPlaying: boolean;
  trackId: AmbientTrackId;
  volume: number;
  autoPauseWithTimer: boolean;
  audioSupported: boolean;
  lastError: string | null;
}

type AudioContextConstructor = typeof AudioContext;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & {
    webkitAudioContext?: AudioContextConstructor;
  };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

interface ActiveAudioNodes {
  masterGain: GainNode;
  stop: () => void;
}

class AmbientAudioEngine {
  private isPlaying = false;
  private trackId: AmbientTrackId = 'brown';
  private volume = 0.45;
  private autoPauseWithTimer = false;
  private lastError: string | null = null;

  private audioCtx: AudioContext | null = null;
  private activeNodes: ActiveAudioNodes | null = null;
  private listeners = new Set<() => void>();
  private cachedSnapshot: AmbientAudioSnapshot | null = null;
  private storeUnsubscribe: (() => void) | null = null;
  private prevTimerStatus: string | null = null;

  private ensureStoreSubscription(): void {
    if (this.storeUnsubscribe) return;
    this.prevTimerStatus = useAppStore.getState().activeTimer.status;
    this.storeUnsubscribe = useAppStore.subscribe((state) => {
      const nextStatus = state.activeTimer.status;
      const wasRunning = this.prevTimerStatus === 'running';
      this.prevTimerStatus = nextStatus;

      if (
        this.autoPauseWithTimer &&
        this.isPlaying &&
        wasRunning &&
        nextStatus !== 'running'
      ) {
        this.pause();
      }
    });
  }

  private notify(): void {
    this.cachedSnapshot = null;
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.ensureStoreSubscription();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AmbientAudioSnapshot => {
    const audioSupported = getAudioContextConstructor() !== null;
    if (
      this.cachedSnapshot &&
      this.cachedSnapshot.isPlaying === this.isPlaying &&
      this.cachedSnapshot.trackId === this.trackId &&
      this.cachedSnapshot.volume === this.volume &&
      this.cachedSnapshot.autoPauseWithTimer === this.autoPauseWithTimer &&
      this.cachedSnapshot.audioSupported === audioSupported &&
      this.cachedSnapshot.lastError === this.lastError
    ) {
      return this.cachedSnapshot;
    }

    this.cachedSnapshot = {
      isPlaying: this.isPlaying,
      trackId: this.trackId,
      volume: this.volume,
      autoPauseWithTimer: this.autoPauseWithTimer,
      audioSupported,
      lastError: this.lastError,
    };
    return this.cachedSnapshot;
  };

  private getOrCreateAudioContext(): AudioContext | null {
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new Ctor();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private tearDownAudioNodes(): void {
    if (!this.activeNodes) return;
    try {
      this.activeNodes.stop();
    } catch {
      // Ignore Web Audio cleanup errors
    }
    this.activeNodes = null;
  }

  private createNoiseBuffer(
    ctx: AudioContext,
    kind: 'brown' | 'pink' | 'rain',
  ): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    const durationSeconds = 3;
    const length = Math.max(1, Math.floor(sampleRate * durationSeconds));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (kind === 'brown') {
      let lastOut = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
      }
      return buffer;
    }

    // Paul Kellet pink noise approximation (used for both pink & rain base)
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, pink * 0.11));
    }
    return buffer;
  }

  private startAudioGraph(): void {
    this.tearDownAudioNodes();
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) {
      return;
    }

    const masterGain = ctx.createGain();
    const effectiveGain = Math.max(0.0001, this.volume * 0.35);
    const now = ctx.currentTime;
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(effectiveGain, now + 0.08);
    masterGain.connect(ctx.destination);

    if (this.trackId === 'focus-hum') {
      const oscLeft = ctx.createOscillator();
      const oscRight = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();

      oscLeft.type = 'sine';
      oscLeft.frequency.setValueAtTime(136.1, now);

      oscRight.type = 'triangle';
      oscRight.frequency.setValueAtTime(140.1, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320, now);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.35, now);

      oscLeft.connect(filter);
      oscRight.connect(subGain);
      subGain.connect(filter);
      filter.connect(masterGain);

      oscLeft.start(now);
      oscRight.start(now);

      this.activeNodes = {
        masterGain,
        stop: () => {
          oscLeft.stop();
          oscRight.stop();
          oscLeft.disconnect();
          oscRight.disconnect();
          subGain.disconnect();
          filter.disconnect();
          masterGain.disconnect();
        },
      };
      return;
    }

    const source = ctx.createBufferSource();
    source.buffer = this.createNoiseBuffer(ctx, this.trackId);
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;

    if (this.trackId === 'brown') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
    } else if (this.trackId === 'pink') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2200, now);
    } else {
      // Rain: band-shaped pink noise with gentle slow LFO cadence
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1250, now);
      filter.Q.setValueAtTime(0.6, now);

      lfo = ctx.createOscillator();
      lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.18, now);
      lfoGain.gain.setValueAtTime(320, now);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start(now);
    }

    source.connect(filter);
    filter.connect(masterGain);
    source.start(now);

    this.activeNodes = {
      masterGain,
      stop: () => {
        source.stop();
        source.disconnect();
        if (lfo) {
          lfo.stop();
          lfo.disconnect();
        }
        lfoGain?.disconnect();
        filter.disconnect();
        masterGain.disconnect();
      },
    };
  }

  play(trackId?: AmbientTrackId): void {
    this.ensureStoreSubscription();
    if (trackId) {
      this.trackId = trackId;
    }
    this.lastError = null;
    try {
      this.startAudioGraph();
      this.isPlaying = true;
    } catch (error) {
      this.isPlaying = false;
      this.tearDownAudioNodes();
      this.lastError =
        error instanceof Error
          ? error.message
          : 'Unable to initialize Web Audio synthesizer.';
    }
    this.notify();
  }

  pause(): void {
    this.isPlaying = false;
    this.tearDownAudioNodes();
    this.notify();
  }

  toggle(): void {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  selectTrack(trackId: AmbientTrackId): void {
    const changed = this.trackId !== trackId;
    this.trackId = trackId;
    if (this.isPlaying && changed) {
      this.play(trackId);
      return;
    }
    this.notify();
  }

  setVolume(nextVolume: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(nextVolume) ? nextVolume : 0.45));
    this.volume = Math.round(clamped * 100) / 100;
    if (this.activeNodes && this.audioCtx) {
      const gain = this.activeNodes.masterGain.gain;
      const now = this.audioCtx.currentTime;
      const targetGain = Math.max(0.0001, this.volume * 0.35);
      if (typeof gain.setTargetAtTime === 'function') {
        gain.setTargetAtTime(targetGain, now, 0.04);
      } else {
        gain.setValueAtTime(targetGain, now);
      }
    }
    this.notify();
  }

  setAutoPauseWithTimer(enabled: boolean): void {
    this.ensureStoreSubscription();
    this.autoPauseWithTimer = enabled;
    this.notify();
  }

  resetForTests(): void {
    this.tearDownAudioNodes();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      void this.audioCtx.close().catch(() => {});
    }
    this.audioCtx = null;
    if (this.storeUnsubscribe) {
      this.storeUnsubscribe();
      this.storeUnsubscribe = null;
    }
    this.isPlaying = false;
    this.trackId = 'brown';
    this.volume = 0.45;
    this.autoPauseWithTimer = false;
    this.lastError = null;
    this.prevTimerStatus = null;
    this.notify();
  }
}

export const ambientAudioEngine = new AmbientAudioEngine();

export function useAmbientAudioState(): AmbientAudioSnapshot {
  return useSyncExternalStore(
    ambientAudioEngine.subscribe,
    ambientAudioEngine.getSnapshot,
    ambientAudioEngine.getSnapshot,
  );
}
