import {
  CloudRain,
  Headphones,
  Pause,
  Play,
  Radio,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { SubAppComponentProps } from '../types';
import {
  AMBIENT_TRACK_PRESETS,
  type AmbientTrackId,
  ambientAudioEngine,
  useAmbientAudioState,
} from './ambientAudioEngine';

const TRACK_ICONS: Record<AmbientTrackId, typeof Waves> = {
  brown: Waves,
  pink: Radio,
  rain: CloudRain,
  'focus-hum': Headphones,
};

const VOLUME_PRESETS = [
  { label: 'Soft', value: 0.2 },
  { label: 'Focus', value: 0.45 },
  { label: 'Deep', value: 0.75 },
] as const;

/**
 * Offline Web Audio ambient soundscape synthesizer sub-app.
 * Playback lives in `ambientAudioEngine` so closing the Sub-App Drawer or
 * switching between Timer, To-Do, and Habits never interrupts focus audio.
 */
export function AmbientAudioSubApp(_props: SubAppComponentProps) {
  const audio = useAmbientAudioState();
  const timerStatus = useAppStore((state) => state.activeTimer.status);

  const activePreset =
    AMBIENT_TRACK_PRESETS.find((preset) => preset.id === audio.trackId) ??
    AMBIENT_TRACK_PRESETS[0];
  const volumePercent = Math.round(audio.volume * 100);

  return (
    <div className="space-y-4">
      {/* Status & Primary Transport Card */}
      <section
        aria-label="Ambient audio player"
        className="rounded-2xl border border-slate-200/90 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="ambient-audio-status"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  audio.isPlaying
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    audio.isPlaying
                      ? 'animate-pulse bg-emerald-500'
                      : 'bg-slate-400'
                  }`}
                />
                {audio.isPlaying ? 'Playing in Background' : 'Standby'}
              </span>
              <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                100% Offline Web Audio
              </span>
            </div>

            <h3 className="mt-2 text-base font-bold text-slate-900 dark:text-white">
              {activePreset.label}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activePreset.subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => ambientAudioEngine.toggle()}
            aria-pressed={audio.isPlaying}
            className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold shadow-xs transition active:scale-[0.98] ${
              audio.isPlaying
                ? 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800'
                : 'bg-sky-600 text-white hover:bg-sky-500'
            }`}
          >
            {audio.isPlaying ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                Pause Audio
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                Play Soundscape
              </>
            )}
          </button>
        </div>

        {audio.lastError && (
          <p
            role="alert"
            className="mt-2.5 rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300"
          >
            {audio.lastError}
          </p>
        )}

        {/* Volume Control */}
        <div className="mt-4 border-t border-slate-200/80 pt-3.5 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="ambient-volume-slider"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {volumePercent === 0 ? (
                <VolumeX className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
              )}
              Master Volume
            </label>
            <span
              data-testid="ambient-volume-value"
              className="tabular-nums text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              {volumePercent}%
            </span>
          </div>

          <input
            id="ambient-volume-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volumePercent}
            aria-label="Ambient audio volume"
            onChange={(event) =>
              ambientAudioEngine.setVolume(Number(event.target.value) / 100)
            }
            className="mt-2 h-2 w-full cursor-pointer accent-sky-600"
          />

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {VOLUME_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => ambientAudioEngine.setVolume(preset.value)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    Math.abs(audio.volume - preset.value) < 0.03
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={audio.autoPauseWithTimer}
                onChange={(event) =>
                  ambientAudioEngine.setAutoPauseWithTimer(event.target.checked)
                }
                className="rounded border-slate-300 accent-sky-600"
              />
              Pause when Focus Timer stops
            </label>
          </div>
        </div>
      </section>

      {/* Soundscape Presets Grid */}
      <section aria-label="Soundscape presets">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Synthesized Soundscapes
          </h4>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Timer: {timerStatus}
          </span>
        </div>

        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {AMBIENT_TRACK_PRESETS.map((preset) => {
            const Icon = TRACK_ICONS[preset.id];
            const selected = audio.trackId === preset.id;

            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => ambientAudioEngine.selectTrack(preset.id)}
                className={`flex items-start gap-3 rounded-2xl border p-3 text-left transition ${
                  selected
                    ? 'border-sky-400 bg-sky-50/80 ring-1 ring-sky-400/30 dark:border-sky-600 dark:bg-sky-950/40'
                    : 'border-slate-200/80 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:bg-slate-800/70'
                }`}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-2xs"
                  style={{ backgroundColor: preset.accentHex }}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                      {preset.label}
                    </span>
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {preset.badge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                    {preset.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <p className="rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
        Audio is synthesized locally on-device with the Web Audio API (no
        streaming network traffic). Closing this panel keeps sound playing on
        top of your Focus Timer, To-Do, or Habits tabs.
      </p>
    </div>
  );
}

export default AmbientAudioSubApp;
