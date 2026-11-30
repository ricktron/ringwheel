import { useState, type FormEvent } from 'react';
import { datesFrom } from '../../presentation/schedule';
import { PRESENTATION_LIMITS, isDateKey, type Meeting, type Timing } from '../../presentation/types';
import type { ScheduleChange } from './props';
import { WEEKDAY_NAMES, longDate, meetingLine, plural, timingSentence } from './view';

interface ScheduleEditorProps {
  timing: Timing;
  meetings: Meeting[];
  disabled: boolean;
  /** "Add several dates" writes many dates at once, which only a draft can do in one step. */
  allowSeveral: boolean;
  /** What the buttons say: a draft saves at once, a drawn order shows a preview first. */
  verb: 'Save' | 'Preview';
  onChange(change: ScheduleChange): void;
}

const TIMING_FIELDS: { key: keyof Timing; label: string }[] = [
  { key: 'minutesPerPresentation', label: 'Minutes per presentation' },
  { key: 'changeoverMinutes', label: 'Minutes between presentations' },
  { key: 'minutesAvailable', label: 'Minutes available per meeting' },
  { key: 'breakMinutes', label: 'Minutes of break per meeting' },
];

const asMinutes = (text: string): number | null => {
  if (text.trim() === '') return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= 1440 ? value : null;
};

/**
 * Timing and meeting dates. It never writes: each change the teacher asks for
 * is handed to the caller, which saves it (a draft) or previews it (a drawn order).
 */
export function ScheduleEditor({ timing, meetings, disabled, allowSeveral, verb, onChange }: ScheduleEditorProps) {
  const [fields, setFields] = useState<Record<keyof Timing, string>>({
    minutesPerPresentation: String(timing.minutesPerPresentation),
    changeoverMinutes: String(timing.changeoverMinutes),
    minutesAvailable: String(timing.minutesAvailable),
    breakMinutes: String(timing.breakMinutes),
  });
  // Follow what is stored whenever it changes underneath the form (a save, an undo, another tab).
  const stored = JSON.stringify(timing);
  const [shownFor, setShownFor] = useState(stored);
  if (shownFor !== stored) {
    setShownFor(stored);
    setFields({
      minutesPerPresentation: String(timing.minutesPerPresentation),
      changeoverMinutes: String(timing.changeoverMinutes),
      minutesAvailable: String(timing.minutesAvailable),
      breakMinutes: String(timing.breakMinutes),
    });
  }
  const [oneDate, setOneDate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [howMany, setHowMany] = useState('6');
  const [editing, setEditing] = useState<string | null>(null);
  const [dateMinutes, setDateMinutes] = useState('');
  const [dateCount, setDateCount] = useState('');

  const typed: Partial<Timing> = {};
  for (const { key } of TIMING_FIELDS) {
    const value = asMinutes(fields[key]);
    if (value !== null) typed[key] = value;
  }
  const typedTiming = Object.keys(typed).length === TIMING_FIELDS.length ? (typed as Timing) : null;
  const timingChanged = typedTiming !== null && JSON.stringify(typedTiming) !== stored;

  const submitTiming = (event: FormEvent) => {
    event.preventDefault();
    if (typedTiming && timingChanged) onChange({ kind: 'timing', timing: typedTiming });
  };

  const several = isDateKey(startDate) ? datesFrom(startDate, weekdays, Math.max(0, Math.min(60, Math.floor(Number(howMany)) || 0))) : [];
  const fresh = (date: string): Meeting => ({ date, state: 'planned', minutesAvailable: null, fixedCount: null });

  const startEditing = (meeting: Meeting) => {
    setEditing(meeting.date);
    setDateMinutes(meeting.minutesAvailable === null ? '' : String(meeting.minutesAvailable));
    setDateCount(meeting.fixedCount === null ? '' : String(meeting.fixedCount));
  };
  const typedCount = dateCount.trim() === '' ? null : Number(dateCount);
  const countValid = typedCount === null || (Number.isInteger(typedCount) && typedCount >= 0 && typedCount <= PRESENTATION_LIMITS.studentsPerDraw);
  const minutesValid = dateMinutes.trim() === '' || asMinutes(dateMinutes) !== null;

  return (
    <div className="space-y-5">
      <form onSubmit={submitTiming} aria-labelledby="timing-heading">
        <h3 id="timing-heading" className="text-xl font-bold">
          Timing
        </h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {TIMING_FIELDS.map(({ key, label }) => (
            <label key={key} className="flex flex-col justify-end gap-1">
              <span className="eyebrow">{label}</span>
              <input
                className="field"
                type="number"
                inputMode="numeric"
                min={0}
                max={1440}
                value={fields[key]}
                onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
                disabled={disabled}
              />
            </label>
          ))}
        </div>
        <p className="mt-2" data-testid="timing-sentence">
          {typedTiming ? timingSentence(typedTiming) : 'Enter a number of minutes from 0 to 1440 in each box.'}
        </p>
        <button type="submit" className="btn mt-2" disabled={disabled || !timingChanged} data-testid="save-timing">
          {verb} timing
        </button>
      </form>

      <section aria-labelledby="meetings-heading">
        <h3 id="meetings-heading" className="text-xl font-bold">
          Meeting dates
        </h3>
        {meetings.length === 0 ? (
          <p className="mt-2 text-ink-dim">No dates entered yet.</p>
        ) : (
          <ul className="mt-2 space-y-2" data-testid="meeting-list">
            {meetings.map((meeting) => (
              <li key={meeting.date} className="rounded-lg border border-line p-3" data-date={meeting.date} data-state={meeting.state}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-bold">{longDate(meeting.date)}</span>
                    <span className="block text-sm text-ink-dim">{meetingLine(timing, meeting)}</span>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn"
                      disabled={disabled}
                      onClick={() => onChange({ kind: 'meeting', meeting: { ...meeting, state: meeting.state === 'planned' ? 'skipped' : 'planned' } })}
                      aria-label={`${meeting.state === 'planned' ? 'Skip' : 'Use'} ${longDate(meeting.date)}`}
                    >
                      {meeting.state === 'planned' ? 'Skip this date' : 'Use this date'}
                    </button>
                    <button type="button" className="btn" disabled={disabled} onClick={() => startEditing(meeting)} aria-label={`Change the time for ${longDate(meeting.date)}`}>
                      Change time…
                    </button>
                    <button type="button" className="btn" disabled={disabled} onClick={() => onChange({ kind: 'remove', date: meeting.date })} aria-label={`Remove ${longDate(meeting.date)}`}>
                      Remove
                    </button>
                  </span>
                </div>
                {editing === meeting.date && (
                  <form
                    className="mt-3 flex flex-wrap items-end gap-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!countValid || !minutesValid) return;
                      onChange({ kind: 'meeting', meeting: { ...meeting, minutesAvailable: asMinutes(dateMinutes), fixedCount: typedCount } });
                      setEditing(null);
                    }}
                  >
                    <label className="flex flex-col gap-1">
                      <span className="eyebrow">Minutes on this date (blank: the usual)</span>
                      <input className="field" type="number" min={0} max={1440} value={dateMinutes} onChange={(e) => setDateMinutes(e.target.value)} />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="eyebrow">Fixed number of presentations (blank: calculated)</span>
                      <input className="field" type="number" min={0} max={PRESENTATION_LIMITS.studentsPerDraw} value={dateCount} onChange={(e) => setDateCount(e.target.value)} />
                    </label>
                    <button type="submit" className="btn" disabled={disabled || !countValid || !minutesValid}>
                      {verb} this date
                    </button>
                    <button type="button" className="btn" onClick={() => setEditing(null)}>
                      Close
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}

        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!isDateKey(oneDate)) return;
            onChange({ kind: 'meeting', meeting: meetings.find((m) => m.date === oneDate) ?? fresh(oneDate) });
            setOneDate('');
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Add a meeting date</span>
            <input className="field" type="date" value={oneDate} onChange={(e) => setOneDate(e.target.value)} disabled={disabled} data-testid="one-date" />
          </label>
          <button type="submit" className="btn" disabled={disabled || !isDateKey(oneDate) || meetings.some((m) => m.date === oneDate)} data-testid="add-date">
            {verb === 'Save' ? 'Add this date' : 'Preview adding this date'}
          </button>
        </form>

        {allowSeveral && (
          <form
            className="mt-4 rounded-lg border border-line p-3"
            onSubmit={(event) => {
              event.preventDefault();
              const add = several.filter((date) => !meetings.some((m) => m.date === date)).map(fresh);
              if (add.length > 0) onChange({ kind: 'meetings', meetings: add });
            }}
          >
            <h4 className="font-bold">Add several dates</h4>
            <p className="text-sm text-ink-dim">The dates are written into the list once. No repeating rule is kept, so a holiday is just a date you remove or skip.</p>
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1">
                <span className="eyebrow">Starting on</span>
                <input className="field" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} disabled={disabled} data-testid="several-start" />
              </label>
              <fieldset className="flex flex-wrap gap-3">
                <legend className="eyebrow">Every</legend>
                {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                  <label key={day} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={weekdays.includes(day)}
                      onChange={(e) => setWeekdays(e.target.checked ? [...weekdays, day] : weekdays.filter((d) => d !== day))}
                      disabled={disabled}
                    />
                    {WEEKDAY_NAMES[day].slice(0, 3)}
                  </label>
                ))}
              </fieldset>
              <label className="flex flex-col gap-1">
                <span className="eyebrow">How many dates</span>
                <input className="field w-24" type="number" min={1} max={60} value={howMany} onChange={(e) => setHowMany(e.target.value)} disabled={disabled} />
              </label>
              <button type="submit" className="btn" disabled={disabled || several.length === 0} data-testid="add-several">
                Add {plural(several.length, 'date')}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
