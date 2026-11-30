import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../../store/useAppStore';
import { AmbientAudioSubApp } from '../AmbientAudioSubApp';
import { ambientAudioEngine } from '../ambientAudioEngine';

function installMockAudioContext() {
  const stopFns: Array<ReturnType<typeof vi.fn>> = [];
  const startFns: Array<ReturnType<typeof vi.fn>> = [];
  const setTargetAtTime = vi.fn();

  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 1;
    sampleRate = 44100;
    destination = {} as AudioDestinationNode;

    resume = vi.fn().mockResolvedValue(undefined);
    close = vi.fn().mockResolvedValue(undefined);

    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          setTargetAtTime,
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      } as unknown as GainNode;
    }

    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      } as unknown as BiquadFilterNode;
    }

    createBuffer(channels: number, length: number, sampleRate: number) {
      const channelData = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: () => channelData,
      } as unknown as AudioBuffer;
    }

    createBufferSource() {
      const start = vi.fn();
      const stop = vi.fn();
      startFns.push(start);
      stopFns.push(stop);
      return {
        buffer: null,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start,
        stop,
      } as unknown as AudioBufferSourceNode;
    }

    createOscillator() {
      const start = vi.fn();
      const stop = vi.fn();
      startFns.push(start);
      stopFns.push(stop);
      return {
        type: 'sine',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start,
        stop,
      } as unknown as OscillatorNode;
    }
  }

  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    writable: true,
    value: MockAudioContext,
  });

  return { startFns, stopFns, setTargetAtTime };
}

describe('Ambient Focus Audio Sub-App', () => {
  const originalAudioContext = window.AudioContext;

  beforeEach(() => {
    ambientAudioEngine.resetForTests();
    localStorage.clear();
    useAppStore.getState().resetAllData();
  });

  afterEach(() => {
    ambientAudioEngine.resetForTests();
    cleanup();
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
  });

  it('synthesizes offline audio, switches soundscapes, adjusts volume, and persists playback after unmount', () => {
    const mockAudio = installMockAudioContext();

    const { unmount } = render(<AmbientAudioSubApp />);
    expect(screen.getByTestId('ambient-audio-status')).toHaveTextContent(
      'Standby',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Play Soundscape' }));
    expect(screen.getByTestId('ambient-audio-status')).toHaveTextContent(
      'Playing in Background',
    );
    expect(mockAudio.startFns).toHaveLength(1);

    // Switching to Alpha Drone stops previous source and starts dual oscillators
    fireEvent.click(screen.getByRole('button', { name: /Alpha Drone/i }));
    expect(mockAudio.stopFns[0]).toHaveBeenCalledTimes(1);
    expect(mockAudio.startFns.length).toBeGreaterThanOrEqual(3);

    // Adjust volume smoothly
    fireEvent.change(screen.getByLabelText('Ambient audio volume'), {
      target: { value: '75' },
    });
    expect(screen.getByTestId('ambient-volume-value')).toHaveTextContent('75%');
    expect(mockAudio.setTargetAtTime).toHaveBeenCalled();

    // Closing the sub-app drawer unmounts the component without stopping playback
    unmount();
    expect(ambientAudioEngine.getSnapshot().isPlaying).toBe(true);

    // Reopening shows live playing state
    render(<AmbientAudioSubApp />);
    expect(screen.getByTestId('ambient-audio-status')).toHaveTextContent(
      'Playing in Background',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pause Audio' }));
    expect(screen.getByTestId('ambient-audio-status')).toHaveTextContent(
      'Standby',
    );
  });

  it('gracefully handles environments without Web Audio and supports auto-pause when timer stops', () => {
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    render(<AmbientAudioSubApp />);

    act(() => {
      useAppStore.getState().setActiveTimer({
        subjectId: null,
        mode: 'stopwatch',
        status: 'running',
        segmentStartTime: Date.now(),
        accumulatedMs: 0,
        sessionStartTime: Date.now(),
      });
    });

    fireEvent.click(screen.getByLabelText('Pause when Focus Timer stops'));
    fireEvent.click(screen.getByRole('button', { name: 'Play Soundscape' }));
    expect(screen.getByTestId('ambient-audio-status')).toHaveTextContent(
      'Playing in Background',
    );

    act(() => {
      useAppStore.getState().setActiveTimer({
        subjectId: null,
        mode: 'stopwatch',
        status: 'idle',
        segmentStartTime: null,
        accumulatedMs: 0,
        sessionStartTime: null,
      });
    });

    expect(screen.getByTestId('ambient-audio-status')).toHaveTextContent(
      'Standby',
    );
  });
});
