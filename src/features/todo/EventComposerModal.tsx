import { useEffect, useState, type FormEvent } from 'react';
import {
  Calendar,
  Clock,
  FileText,
  GraduationCap,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type {
  CalendarEvent,
  CalendarEventCategory,
  LogicalDate,
} from '../../types/domain';
import { formatLogicalDateShort } from '../../utils/date';
import { isValidScheduledTime } from '../../utils/taskSplit';

interface EventComposerModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDate: LogicalDate;
  editingEvent?: CalendarEvent | null;
  onSaved?: (message: string, focusDate?: LogicalDate) => void;
}

const CATEGORY_OPTIONS: ReadonlyArray<{
  id: CalendarEventCategory;
  label: string;
  icon: typeof Calendar;
  activeClass: string;
}> = [
  {
    id: 'class',
    label: 'Class',
    icon: GraduationCap,
    activeClass: 'bg-sky-600 text-white shadow-xs',
  },
  {
    id: 'exam',
    label: 'Exam',
    icon: FileText,
    activeClass: 'bg-rose-600 text-white shadow-xs',
  },
  {
    id: 'meeting',
    label: 'Meeting',
    icon: Users,
    activeClass: 'bg-violet-600 text-white shadow-xs',
  },
  {
    id: 'other',
    label: 'Other',
    icon: Calendar,
    activeClass: 'bg-slate-800 text-white shadow-xs dark:bg-white dark:text-slate-950',
  },
];

export function EventComposerModal({
  isOpen,
  onClose,
  defaultDate,
  editingEvent = null,
  onSaved,
}: EventComposerModalProps) {
  const addCalendarEvent = useAppStore((state) => state.addCalendarEvent);
  const updateCalendarEvent = useAppStore((state) => state.updateCalendarEvent);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CalendarEventCategory>('class');
  const [startDate, setStartDate] = useState<LogicalDate>(defaultDate);
  const [endDate, setEndDate] = useState<LogicalDate>(defaultDate);
  const [allDay, setAllDay] = useState(false);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingEvent) {
      setTitle(editingEvent.title);
      setCategory(editingEvent.category);
      setStartDate(editingEvent.startDate);
      setEndDate(editingEvent.endDate ?? editingEvent.startDate);
      const isAllDay = Boolean(editingEvent.allDay) || !editingEvent.startTime;
      setAllDay(isAllDay);
      setStartTime(editingEvent.startTime ?? '09:00');
      setEndTime(editingEvent.endTime ?? '');
      setLocation(editingEvent.location ?? '');
      setNotes(editingEvent.notes ?? '');
    } else {
      setTitle('');
      setCategory('class');
      setStartDate(defaultDate);
      setEndDate(defaultDate);
      setAllDay(false);
      setStartTime('09:00');
      setEndTime('10:00');
      setLocation('');
      setNotes('');
    }
  }, [defaultDate, editingEvent, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isEditing = Boolean(editingEvent);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Please enter an event name.');
      return;
    }

    const effectiveEndDate = endDate && endDate >= startDate ? endDate : startDate;
    if (endDate && endDate < startDate) {
      setError('End date must be on or after the start date.');
      return;
    }

    if (!allDay) {
      if (!isValidScheduledTime(startTime)) {
        setError('Please choose a valid start time.');
        return;
      }
      if (endTime.trim() && !isValidScheduledTime(endTime)) {
        setError('Please choose a valid end time.');
        return;
      }
      if (
        endTime.trim() &&
        effectiveEndDate === startDate &&
        endTime.trim() <= startTime.trim()
      ) {
        setError('End time must be after the start time.');
        return;
      }
    }

    const payload = {
      title: trimmedTitle,
      category,
      startDate,
      endDate: effectiveEndDate !== startDate ? effectiveEndDate : undefined,
      allDay,
      startTime: allDay ? undefined : startTime.trim(),
      endTime: allDay || !endTime.trim() ? undefined : endTime.trim(),
      location: location.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    if (editingEvent) {
      updateCalendarEvent(editingEvent.id, payload);
      onSaved?.(`Updated "${trimmedTitle}".`, startDate);
    } else {
      addCalendarEvent({
        ...payload,
        externalSource: 'uprosc',
      });
      onSaved?.(
        `Added "${trimmedTitle}" on ${formatLogicalDateShort(startDate)}.`,
        startDate,
      );
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] backdrop-blur-xs [@media(orientation:landscape)_and_(max-height:500px)]:p-2"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-composer-title"
        className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[calc(100dvh-1rem)] [@media(orientation:landscape)_and_(max-height:500px)]:p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="event-composer-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              {isEditing ? 'Edit Calendar Event' : 'Add Calendar Event'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Schedule classes, exams, or meetings without affecting your daily To-Do goal.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event modal"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          {/* Category Chips */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Type
            </span>
            <div
              role="group"
              aria-label="Event type"
              className="grid grid-cols-4 gap-1.5"
            >
              {CATEGORY_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = category === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategory(option.id)}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-semibold transition ${
                      active
                        ? `border-transparent ${option.activeClass}`
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Event Title */}
          <div>
            <label
              htmlFor="event-title-input"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Event Title
            </label>
            <input
              id="event-title-input"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error && e.target.value.trim()) setError(null);
              }}
              placeholder="e.g., Organic Chemistry Lecture"
              maxLength={160}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          {/* Dates & All-Day Toggle */}
          <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Clock className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
                Date &amp; Time
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={allDay}
                onClick={() => setAllDay((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  allDay
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                All-Day {allDay ? 'On' : 'Off'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="event-start-date-input"
                  className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                >
                  Start Date
                </label>
                <input
                  id="event-start-date-input"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    if (!endDate || endDate < nextStart) {
                      setEndDate(nextStart);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="event-end-date-input"
                  className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                >
                  End Date
                </label>
                <input
                  id="event-end-date-input"
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            {!allDay && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="event-start-time-input"
                    className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Start Time
                  </label>
                  <input
                    id="event-start-time-input"
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="event-end-time-input"
                    className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                  >
                    End Time (Optional)
                  </label>
                  <input
                    id="event-end-time-input"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Location */}
          <div>
            <label
              htmlFor="event-location-input"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              Location (Optional)
            </label>
            <input
              id="event-location-input"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g., Science Hall 302"
              maxLength={160}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          {/* Notes */}
          <div>
            <label
              htmlFor="event-notes-input"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Notes (Optional)
            </label>
            <textarea
              id="event-notes-input"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Chapters covered, professor office hours, or link..."
              maxLength={1000}
              className="w-full resize-none rounded-xl border border-slate-300 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sky-500"
            >
              {isEditing ? 'Save Event' : 'Add Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
