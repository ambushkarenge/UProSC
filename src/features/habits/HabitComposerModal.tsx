import { useEffect, useState } from 'react';
import { Check, Flame } from 'lucide-react';
import { ModalDialog } from '../../components/ModalDialog';
import { useAppStore } from '../../store/useAppStore';
import type { Habit } from '../../types/domain';
import {
  getHabitIconComponent,
  HABIT_COLOR_OPTIONS,
  HABIT_ICON_OPTIONS,
} from './habitOptions';

interface HabitComposerModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingHabit: Habit | null;
  defaultColorIndex?: number;
  onSaved?: (message: string) => void;
}

/**
 * Accessible modal for creating or editing a daily habit with custom icon & color.
 */
export function HabitComposerModal({
  isOpen,
  onClose,
  editingHabit,
  defaultColorIndex = 0,
  onSaved,
}: HabitComposerModalProps) {
  const addHabit = useAppStore((state) => state.addHabit);
  const updateHabit = useAppStore((state) => state.updateHabit);

  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string>('flame');
  const [color, setColor] = useState<string>(HABIT_COLOR_OPTIONS[1].hex);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNameError(null);
    if (editingHabit) {
      setName(editingHabit.name);
      setIcon(editingHabit.icon);
      setColor(editingHabit.color);
    } else {
      setName('');
      setIcon('flame');
      setColor(
        HABIT_COLOR_OPTIONS[defaultColorIndex % HABIT_COLOR_OPTIONS.length].hex,
      );
    }
  }, [defaultColorIndex, editingHabit, isOpen]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Enter a habit name.');
      return;
    }

    if (editingHabit) {
      updateHabit(editingHabit.id, {
        name: trimmed,
        icon,
        color,
      });
      onSaved?.(`Updated habit "${trimmed}".`);
    } else {
      addHabit({
        name: trimmed,
        icon,
        color,
      });
      onSaved?.(`Added habit "${trimmed}".`);
    }
    onClose();
  };

  const PreviewIcon = getHabitIconComponent(icon);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel={editingHabit ? 'Edit Habit' : 'New Habit'}
      title={editingHabit ? 'Edit Habit' : 'New Daily Habit'}
      subtitle="Feeds Ring 3 & your 5:00 AM consistency heatmap"
      icon={
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
          <Flame className="h-4 w-4" aria-hidden="true" />
        </span>
      }
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Live Preview Pill */}
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/70">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
            style={{ backgroundColor: color }}
          >
            <PreviewIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {name.trim() || 'Your Daily Habit'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              One-tap daily check-in · 5:00 AM logical day
            </p>
          </div>
        </div>

        {/* Name Field */}
        <div>
          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Habit Name
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError && e.target.value.trim()) {
                  setNameError(null);
                }
              }}
              onBlur={() => {
                if (!name.trim()) {
                  setNameError('Enter a habit name.');
                }
              }}
              placeholder="e.g. Solve 10 Practice Problems"
              maxLength={60}
              aria-invalid={Boolean(nameError)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          {nameError && (
            <span
              role="alert"
              className="mt-1 block text-[11px] font-medium text-rose-600 dark:text-rose-400"
            >
              {nameError}
            </span>
          )}
        </div>

        {/* Icon Picker */}
        <div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Icon
          </span>
          <div
            role="radiogroup"
            aria-label="Habit icon"
            className="mt-1.5 grid grid-cols-6 gap-2"
          >
            {HABIT_ICON_OPTIONS.map((option) => {
              const IconComp = option.icon;
              const selected = icon === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={`Icon ${option.label}`}
                  onClick={() => setIcon(option.id)}
                  className={`flex h-10 items-center justify-center rounded-xl border transition ${
                    selected
                      ? 'border-sky-500 bg-sky-50 text-sky-600 ring-2 ring-sky-500/30 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <IconComp className="h-4 w-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>

        {/* Color Swatch Picker */}
        <div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Accent Color
          </span>
          <div
            role="radiogroup"
            aria-label="Habit color"
            className="mt-1.5 flex flex-wrap items-center gap-2"
          >
            {HABIT_COLOR_OPTIONS.map((option) => {
              const selected = color === option.hex;
              return (
                <button
                  key={option.hex}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={`Color ${option.name}`}
                  onClick={() => setColor(option.hex)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                    selected
                      ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: option.hex }}
                >
                  {selected && (
                    <Check className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sky-500"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {editingHabit ? 'Save Habit' : 'Create Habit'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
