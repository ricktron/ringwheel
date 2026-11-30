/**
 * What the Presentations screens show, worked out from stored data.
 *
 * Pure: no React, no storage, no clock. Every function here takes the draw,
 * the roster and today's date, so the same code is checked by unit tests and
 * drawn by the screens.
 *
 * The rule this file exists to keep: the Run view is the one teacher view fit
 * for mirroring, so nothing `runView` returns may contain the name of a
 * presenter the class has not been shown.
 */
import { PASS_OVER_BY_CODE, nextOnDeck, nextUp, passOverReason, type EligibilityContext, type PassOverReason } from '../../presentation/eligibility';
import { ENTRY_STATUS_LABEL, PASS_OVER_LABEL, SKIP_REASON_LABEL, undoLabel, type Names } from '../../presentation/describe';
import { lastUndoable } from '../../presentation/replay';
import { planSchedule, slotsFor } from '../../presentation/schedule';
import { nextDay, type DateKey, type Meeting, type PresentationDraw, type RosterEntry, type Timing } from '../../presentation/types';

// ---------------------------------------------------------------------------
// Words and dates
// ---------------------------------------------------------------------------

export const plural = (count: number, noun: string, many = `${noun}s`): string => `${count} ${count === 1 ? noun : many}`;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Day of the week for a calendar day, by arithmetic, so no time zone can shift it. 0 is Sunday. */
export function weekdayOf(date: DateKey): number {
  const [y, m, d] = date.split('-').map(Number);
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const yy = m < 3 ? y - 1 : y;
  return (yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) + t[m - 1] + d) % 7;
}

/** "Tuesday, December 1, 2026". */
export function longDate(date: DateKey): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS[weekdayOf(date)]}, ${MONTHS[m - 1]} ${d}, ${y}`;
}

/** "Tue, Dec 1". */
export function shortDate(date: DateKey): string {
  const [, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS[weekdayOf(date)].slice(0, 3)}, ${MONTHS[m - 1].slice(0, 3)} ${d}`;
}

export const WEEKDAY_NAMES: readonly string[] = WEEKDAYS;

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** What stands in for a name that must not be shown. */
export const UNREVEALED_PRESENTER = 'a presenter who has not been revealed';
export const UNREVEALED_STUDENT = 'a student who has not been revealed';

export interface RosterStudent extends RosterEntry {
  email?: string;
}

/**
 * A label for each roster student. Two students with the same name get their
 * email, or a number, so the teacher can tell them apart.
 *
 * An email is the teacher's information. With `emails` false it is never
 * used, and a number is given instead: that is the form for anything on the
 * Run view, which may be on the projector.
 */
export function rosterLabels(roster: RosterStudent[], emails = true): Map<string, string> {
  const count = new Map<string, number>();
  for (const student of roster) count.set(student.name, (count.get(student.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const student of roster) {
    if ((count.get(student.name) ?? 0) < 2) {
      labels.set(student.id, student.name);
      continue;
    }
    const n = (seen.get(student.name) ?? 0) + 1;
    seen.set(student.name, n);
    labels.set(student.id, `${student.name} (${emails && student.email ? student.email : n})`);
  }
  return labels;
}

/** The name for a place in the draw: the roster's current spelling when there is one, otherwise the name at the draw. */
export function entryName(draw: PresentationDraw, index: number, labels: Map<string, string>): string {
  const entry = draw.entries[index];
  if (!entry) return '?';
  return labels.get(entry.studentId) ?? entry.nameAtDraw;
}

/** Names for a teacher-only screen: every name, as the teacher knows it. */
export function allNames(draw: PresentationDraw, roster: RosterStudent[]): Names {
  const labels = rosterLabels(roster);
  return {
    entry: (index) => entryName(draw, index, labels),
    student: (id) => labels.get(id) ?? draw.entries.find((entry) => entry.studentId === id)?.nameAtDraw ?? 'a student no longer on the roster',
  };
}

/** The name as written on the roster (or at the draw), with nothing added. This is what a class may be shown. */
function writtenName(draw: PresentationDraw, index: number, roster: RosterStudent[]): string {
  const entry = draw.entries[index];
  if (!entry) return '?';
  return roster.find((student) => student.id === entry.studentId)?.name ?? entry.nameAtDraw;
}

/**
 * Names for the view that may be mirrored: a name is given only for a
 * presenter the class has already been shown, and it is the name as written,
 * never an email. Everyone else is a placeholder.
 */
export function revealedNames(draw: PresentationDraw, roster: RosterStudent[]): Names {
  const shown = (index: number): boolean => draw.entries[index]?.revealedAt != null;
  return {
    entry: (index) => (shown(index) ? writtenName(draw, index, roster) : UNREVEALED_PRESENTER),
    student: (id) => {
      const index = draw.entries.findIndex((entry) => entry.studentId === id);
      return index >= 0 && shown(index) ? writtenName(draw, index, roster) : UNREVEALED_STUDENT;
    },
  };
}

// ---------------------------------------------------------------------------
// The Run view
// ---------------------------------------------------------------------------

/** "2 absent today, 1 held to a later meeting". Counts and reasons, never names. */
export function reasonCounts(reasons: PassOverReason[]): string {
  const counts = new Map<PassOverReason, number>();
  for (const reason of reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts].map(([reason, count]) => `${count} ${PASS_OVER_LABEL[reason]}`).join(', ');
}

export interface RunView {
  title: string;
  state: 'not_started' | 'presenting' | 'between' | 'finished' | 'archived';
  /** The presenter the class is looking at now, or null. Always a revealed name. */
  presentingEntry: number | null;
  presentingName: string | null;
  /** Another presenter the teacher has already shown as on deck, if any. */
  onDeckName: string | null;
  done: number;
  /** Presenters in the draw, not counting those who will not present. */
  total: number;
  doneToday: number;
  /** The presenter a Reveal would show. A place in the draw, never a name. */
  nextEntry: number | null;
  /** The presenter "Show next on deck" would show, when nobody is on deck yet. A place in the draw, never a name. */
  deckEntry: number | null;
  /** One line about who is next. Counts and reasons only. */
  nextLine: string;
  /** The most recent action Undo would reverse, with a label that names only revealed presenters. */
  undo: { event: number; label: string; caution: string } | null;
  progressLine: string;
}

export function runView(draw: PresentationDraw, roster: RosterStudent[], ctx: EligibilityContext): RunView {
  // Every name in this view comes through `revealedNames`, and from nowhere else.
  const names = revealedNames(draw, roster);
  const presenting = draw.entries.findIndex((entry) => entry.status === 'presenting');
  const onDeck = draw.entries.findIndex((entry) => entry.status === 'on_deck');
  const done = draw.entries.filter((entry) => entry.status === 'done').length;
  const total = draw.entries.filter((entry) => entry.status !== 'skipped').length;
  const doneToday = draw.entries.filter((entry) => entry.status === 'done' && entry.completedOn === ctx.today).length;
  const open = draw.entries.some((entry) => entry.status === 'waiting' || entry.status === 'presenting' || entry.status === 'on_deck');
  const archived = draw.status === 'archived';

  const next = draw.order ? nextUp(draw, ctx) : { entry: null, passed: [] };
  const passed = next.passed.map(([, code]) => PASS_OVER_BY_CODE[code]);
  const waiting = draw.entries.filter((entry) => entry.status === 'waiting' || entry.status === 'on_deck').length;
  let nextLine: string;
  if (archived) nextLine = 'This draw is archived. Restore it from the archive to continue.';
  else if (!open) nextLine = 'All presentations are complete.';
  else if (next.entry !== null) {
    nextLine = passed.length === 0 ? 'The next presenter is ready.' : `The next presenter is ready. ${plural(passed.length, 'presenter')} ahead of them will be passed over: ${reasonCounts(passed)}.`;
  } else if (waiting === 0) nextLine = 'Nobody else is waiting to present.';
  else nextLine = `Nobody is available right now (${reasonCounts(passed)}).`;

  const target = draw.order && draw.base ? lastUndoable(draw.events, draw.base.at) : null;
  const undo = target ? { event: target.n, ...undoLabel(target, names) } : null;

  return {
    title: draw.title,
    state: archived ? 'archived' : presenting >= 0 ? 'presenting' : !open ? 'finished' : done > 0 || draw.entries.some((entry) => entry.revealedAt !== null) ? 'between' : 'not_started',
    presentingEntry: presenting >= 0 ? presenting : null,
    presentingName: presenting >= 0 ? names.entry(presenting) : null,
    onDeckName: onDeck >= 0 ? names.entry(onDeck) : null,
    done,
    total,
    doneToday,
    nextEntry: archived ? null : next.entry,
    deckEntry: archived || !draw.order || onDeck >= 0 ? null : nextOnDeck(draw, ctx),
    nextLine,
    undo,
    progressLine: `${done} of ${total} done. ${doneToday} presented today.`,
  };
}

/** A draw's title, for a record that may not check out: never anything but text. */
export function titleOf(draw: { title?: unknown }): string {
  return typeof draw.title === 'string' && draw.title !== '' ? draw.title : 'A draw with no readable title';
}

// ---------------------------------------------------------------------------
// The alphabetical list (opened on request in the Run view)
// ---------------------------------------------------------------------------

export interface ListRow {
  entry: number;
  name: string;
  onRoster: boolean;
  status: PresentationDraw['entries'][number]['status'];
  /** In words. Says nothing about a place in the order. */
  statusText: string;
  absentToday: boolean;
  /** Still to present: may be marked absent, deferred or skipped. */
  open: boolean;
}

/**
 * Everyone in the draw, by name. Alphabetical order says nothing about the
 * drawn order, and no place in the order is included.
 */
export function listRows(draw: PresentationDraw, roster: RosterStudent[], today: DateKey): ListRow[] {
  // This list opens on the Run view, so two students with one name are told apart by a number, never an email.
  const labels = rosterLabels(roster, false);
  return draw.entries
    .map((entry, index): ListRow => {
      const absentToday = draw.absences.some((absence) => absence.entry === index && absence.date === today);
      const open = entry.status === 'waiting' || entry.status === 'on_deck' || entry.status === 'presenting';
      const parts = [entry.status === 'skipped' && entry.skipReason ? `${ENTRY_STATUS_LABEL.skipped} (${SKIP_REASON_LABEL[entry.skipReason]})` : ENTRY_STATUS_LABEL[entry.status]];
      if (absentToday) parts.push('absent today');
      if (open && entry.notBefore !== null && entry.notBefore > today) parts.push(`held until ${shortDate(entry.notBefore)}`);
      return {
        entry: index,
        name: entryName(draw, index, labels),
        onRoster: labels.has(entry.studentId),
        status: entry.status,
        statusText: parts.join(', '),
        absentToday,
        open,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || a.entry - b.entry);
}

/** The first day a "next meeting" hold would end: the next planned meeting after today, or tomorrow. */
export function nextMeetingDate(draw: PresentationDraw, today: DateKey): DateKey {
  return draw.meetings.find((meeting) => meeting.state === 'planned' && meeting.date > today)?.date ?? nextDay(today);
}

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

/** "6 minutes each, 1 minute between, 45 minutes available: 6 presentations per meeting." */
export function timingSentence(timing: Timing): string {
  const parts = [`${plural(timing.minutesPerPresentation, 'minute')} each`, `${plural(timing.changeoverMinutes, 'minute')} between`, `${plural(timing.minutesAvailable, 'minute')} available`];
  if (timing.breakMinutes > 0) parts.push(`${plural(timing.breakMinutes, 'minute')} of break`);
  return `${parts.join(', ')}: ${plural(slotsFor(timing), 'presentation')} per meeting.`;
}

export function meetingLine(timing: Timing, meeting: Meeting): string {
  if (meeting.state === 'skipped') return 'Skipped: no presentations on this date.';
  const how = meeting.fixedCount !== null ? 'a count you set' : meeting.minutesAvailable !== null ? `${plural(meeting.minutesAvailable, 'minute')} on this date` : 'the usual minutes';
  return `${plural(slotsFor(timing, meeting), 'presentation fits', 'presentations fit')} (${how}).`;
}

export interface ScheduleSummary {
  /** Meetings from today on, with how many presenters are estimated for each. Counts only. */
  meetings: { date: DateKey; slots: number; presenters: number }[];
  /** Still to present, including whoever is presenting now. */
  waiting: number;
  scheduled: number;
  unscheduled: number;
  blocked: number;
  meetingsNeeded: number;
  perMeeting: number;
}

/** The schedule as counts. No name and no place in the order is included. */
export function scheduleSummary(draw: PresentationDraw, ctx: EligibilityContext): ScheduleSummary {
  const plan = planSchedule(draw, ctx);
  const meetings = plan.meetings.map((meeting) => ({ date: meeting.date, slots: meeting.slots, presenters: meeting.entries.length }));
  const scheduled = meetings.reduce((sum, meeting) => sum + meeting.presenters, 0);
  return {
    meetings,
    waiting: scheduled + plan.unscheduled.length + plan.blocked.length,
    scheduled,
    unscheduled: plan.unscheduled.length,
    blocked: plan.blocked.length,
    meetingsNeeded: plan.meetingsNeeded,
    perMeeting: slotsFor(draw.timing),
  };
}

export function scheduleSentences(summary: ScheduleSummary): string[] {
  const out = [`${plural(summary.waiting, 'presenter')} still to present. ${plural(summary.perMeeting, 'presentation')} fit in a usual meeting.`];
  if (summary.meetings.length === 0) out.push('No meeting dates from today on have been entered.');
  if (summary.unscheduled > 0) {
    out.push(`${plural(summary.unscheduled, 'presenter does', 'presenters do')} not fit in the dates entered. About ${plural(summary.meetingsNeeded, 'more meeting')} needed.`);
  } else if (summary.waiting > 0 && summary.meetings.length > 0) out.push('Everyone who can be given a date fits in the dates entered.');
  if (summary.blocked > 0) {
    out.push(`${plural(summary.blocked, 'presenter')} cannot be given a date right now (not on the roster, not presenting in this class, or left out of this draw with no return date).`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Who is in a draw
// ---------------------------------------------------------------------------

export interface PersonRow {
  studentId: string;
  name: string;
  /** Place in the draw's entries, or null for a roster student who is not in the draw. */
  entry: number | null;
  onRoster: boolean;
  notPresentingInClass: boolean;
  exclusion: PresentationDraw['exclusions'][number] | null;
  /** Why a Reveal would pass this student over today, or null. */
  passOver: PassOverReason | null;
}

/** Everyone on the roster and everyone in the draw, by name. */
export function peopleRows(draw: PresentationDraw, roster: RosterStudent[], ctx: EligibilityContext): PersonRow[] {
  const labels = rosterLabels(roster);
  const rows: PersonRow[] = [];
  const base = (studentId: string, name: string, entry: number | null, onRoster: boolean): PersonRow => ({
    studentId,
    name,
    entry,
    onRoster,
    notPresentingInClass: ctx.inactive.some((item) => item.studentId === studentId),
    exclusion: draw.exclusions.find((exclusion) => exclusion.studentId === studentId) ?? null,
    passOver: entry === null ? null : passOverReason(draw, entry, ctx),
  });
  draw.entries.forEach((entry, index) => rows.push(base(entry.studentId, entryName(draw, index, labels), index, labels.has(entry.studentId))));
  for (const student of roster) {
    if (!draw.entries.some((entry) => entry.studentId === student.id)) rows.push(base(student.id, labels.get(student.id) ?? student.name, null, true));
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || a.studentId.localeCompare(b.studentId));
}

// ---------------------------------------------------------------------------
// Peek (teacher only)
// ---------------------------------------------------------------------------

export interface PeekRow {
  entry: number;
  name: string;
  /** Why a Reveal would pass them over today, or null if they are next in line. */
  passOver: PassOverReason | null;
  onDeck: boolean;
}

/**
 * The next presenters in the working order, with any reason they would be
 * passed over today. Teacher only: this is the order the class has not seen.
 * Names are as written on the roster; two with one name are numbered.
 */
export function peekRows(draw: PresentationDraw, roster: RosterStudent[], ctx: EligibilityContext, count = 5): PeekRow[] {
  const labels = rosterLabels(roster, false);
  const rows: PeekRow[] = [];
  for (const index of draw.sequence) {
    const entry = draw.entries[index];
    if (entry.status !== 'waiting' && entry.status !== 'on_deck') continue;
    rows.push({ entry: index, name: entryName(draw, index, labels), passOver: passOverReason(draw, index, ctx), onDeck: entry.status === 'on_deck' });
    if (rows.length >= count) break;
  }
  return rows;
}

// ---------------------------------------------------------------------------
// The record as a spreadsheet (teacher only)
// ---------------------------------------------------------------------------

export const RECORD_CSV_HEADER = ['Draw', 'Place drawn', 'Presenter', 'Added later', 'Place now', 'Status', 'Done on', 'Reason', 'Revealed', 'Held until'];

/**
 * One row per presenter, in the order that was drawn, then anyone added
 * later. Rows only: the page writes them with the shared CSV writer, which
 * prefixes cells a spreadsheet might run as a formula (see needsFormulaPrefix
 * in src/data/local/csv.ts and "Privacy" in docs/LOCAL_MODE.md).
 */
export function recordRows(draw: PresentationDraw, roster: RosterStudent[]): string[][] {
  if (!draw.order) return [RECORD_CSV_HEADER];
  const labels = rosterLabels(roster);
  const drawnCount = draw.order.inputIds.length;
  const places = [...draw.order.drawn, ...draw.entries.map((_, index) => index).filter((index) => index >= drawnCount)];
  const rows = places.map((index, place) => {
    const entry = draw.entries[index];
    return [
      draw.title,
      index >= drawnCount ? '' : String(place + 1),
      entryName(draw, index, labels),
      index >= drawnCount ? 'yes' : '',
      String(draw.sequence.indexOf(index) + 1),
      ENTRY_STATUS_LABEL[entry.status],
      entry.completedOn ?? '',
      entry.skipReason ? SKIP_REASON_LABEL[entry.skipReason] : '',
      entry.revealedAt ? 'yes' : 'no',
      entry.notBefore ?? '',
    ];
  });
  return [RECORD_CSV_HEADER, ...rows];
}
