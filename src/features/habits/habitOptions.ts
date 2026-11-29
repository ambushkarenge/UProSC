import type { ComponentType } from 'react';
import {
  BookOpen,
  Brain,
  Code2,
  Droplets,
  Dumbbell,
  Flame,
  Heart,
  Moon,
  Pencil,
  Sparkles,
  Sun,
  Target,
} from 'lucide-react';
import { SUBJECT_COLOR_OPTIONS } from '../timer/subjectColors';

export interface HabitIconOption {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
}

export const HABIT_ICON_OPTIONS: readonly HabitIconOption[] = [
  { id: 'flame', label: 'Streak Flame', icon: Flame },
  { id: 'book', label: 'Reading', icon: BookOpen },
  { id: 'brain', label: 'Deep Review', icon: Brain },
  { id: 'dumbbell', label: 'Workout', icon: Dumbbell },
  { id: 'droplets', label: 'Hydration', icon: Droplets },
  { id: 'code', label: 'Coding', icon: Code2 },
  { id: 'moon', label: 'Sleep Wind-Down', icon: Moon },
  { id: 'sun', label: 'Morning Routine', icon: Sun },
  { id: 'target', label: 'Goal Focus', icon: Target },
  { id: 'heart', label: 'Wellness', icon: Heart },
  { id: 'pencil', label: 'Journaling', icon: Pencil },
  { id: 'sparkles', label: 'Mindfulness', icon: Sparkles },
] as const;

export const HABIT_COLOR_OPTIONS = SUBJECT_COLOR_OPTIONS;

export const QUICK_STARTER_HABITS = [
  { name: 'Morning Review', icon: 'brain', color: '#0ea5e9' },
  { name: 'Workout', icon: 'dumbbell', color: '#10b981' },
  { name: 'Read 20 Pages', icon: 'book', color: '#8b5cf6' },
  { name: 'Hydrate 2L', icon: 'droplets', color: '#14b8a6' },
] as const;

const ICON_MAP = new Map(HABIT_ICON_OPTIONS.map((opt) => [opt.id, opt.icon]));

export function getHabitIconComponent(
  iconId: string,
): ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }> {
  return ICON_MAP.get(iconId) ?? Flame;
}
