/**
 * Words for Presentation Draw.
 *
 * One place for every label and sentence, so the record, the buttons and the
 * status lines always say the same thing.
 *
 * Pure. This module never looks a name up: every name it prints is handed to
 * it by the caller, who decides whether that name may be shown.
 */
import type { PresentationUsage } from './capacity';
import { PASS_OVER_BY_CODE, type PassOverReason } from './eligibility';
import type { ClassLogEntry, DateKey, DrawEvent, DrawStatus, EntryStatus, EventKind, ExclusionReason, InactiveReason, PresentationData, SkipReason } from './types';

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const DRAW_STATUS_LABEL: Record<DrawStatus, string> = {
  draft: 'Draft',
  ready: 'Ready: order drawn, nobody revealed yet',
  in_progress: 'In progress',
  finished: 'Finished',
  archived: 'Archived',
};

export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = {
  waiting: 'Waiting',
  on_deck: 'On deck',
  presenting: 'Presenting now',
  done: 'Done',
  skipped: 'Will not present in this draw',
};

export const INACTIVE_REASON_LABEL: Record<InactiveReason, string> = {
  left_the_class: 'Left the class',
  presents_another_way: 'Presents another way',
  teacher_choice: "Teacher's choice",
};

export const EXCLUSION_REASON_LABEL: Record<ExclusionReason, string> = {
  excused: 'Excused',
  presents_another_way: 'Presents another way',
  teacher_choice: "Teacher's choice",
};

export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  will_not_present: 'Will not present',
  presented_another_way: 'Presented another way',
  other: 'Other',
};

/** Why someone ahead in the order was not revealed. */
export const PASS_OVER_LABEL: Record<PassOverReason, string> = {
  not_on_roster: 'no longer on the roster',
  not_presenting: 'not presenting in this class',
  excluded: 'left out of this draw',
  held: 'held to a later meeting',
  absent: 'absent today',
};

// ---------------------------------------------------------------------------
// Privacy and projector wording
// ---------------------------------------------------------------------------

/** What "hidden" does and does not mean. Shown wherever a draw is created or backed up. */
export const HIDDEN_NOT_LOCKED = "Hidden from the projector, not locked. Anyone who can use this computer's browser, or open a backup file, can see the order.";

export const BACKUP_CONTAINS_ORDER = 'A backup of a class with an unfinished draw contains the order.';

/**
 * For the Run view. It shows only revealed names unless Peek is held, so it is
 * never described as safe to mirror without that condition, and it points to
 * the student display, which is the projector view.
 */
export const MIRROR_NOTE = 'This view shows only names you have revealed, except while you hold Peek. For the projector, use the student display.';

/** For any screen that shows names that have not been revealed. */
export const TEACHER_ONLY_WARNING = 'Teacher only. This screen shows names that have not been revealed. Do not show it on the projector.';

/** For the other teacher screens. They are not described as fit for the projector. */
export const TEACHER_SCREEN_NOTE = 'Teacher screen. For the projector, use the student display: open it from the Run view.';

export type PresentScreen = 'run' | 'display' | 'home' | 'eligibility' | 'setup' | 'schedule' | 'record' | 'peek';

/**
 * Who each screen is for. The student display is the projector's own view.
 * The Run view is the only teacher view that may be mirrored, and only while
 * Peek is not held ('mirror_ok' means exactly that, never "safe").
 * Every other screen is a teacher screen, whether or not it shows the order.
 */
export const PRESENT_SCREENS: Record<PresentScreen, { audience: 'projector' | 'mirror_ok' | 'teacher'; showsUnrevealedOrder: boolean }> = {
  display: { audience: 'projector', showsUnrevealedOrder: false },
  run: { audience: 'mirror_ok', showsUnrevealedOrder: false },
  home: { audience: 'teacher', showsUnrevealedOrder: false },
  eligibility: { audience: 'teacher', showsUnrevealedOrder: false },
  setup: { audience: 'teacher', showsUnrevealedOrder: false },
  schedule: { audience: 'teacher', showsUnrevealedOrder: false },
  record: { audience: 'teacher', showsUnrevealedOrder: true },
  peek: { audience: 'teacher', showsUnrevealedOrder: true },
};

/** The line a screen shows about the projector. Empty for the student display, which has no teacher wording. */
export function screenNotice(screen: PresentScreen): string {
  const { audience, showsUnrevealedOrder } = PRESENT_SCREENS[screen];
  if (showsUnrevealedOrder) return TEACHER_ONLY_WARNING;
  if (audience === 'mirror_ok') return MIRROR_NOTE;
  return audience === 'teacher' ? TEACHER_SCREEN_NOTE : '';
}

/** True when the data holds an order with at least one presenter the class has not been shown. */
export function holdsUnrevealedOrder(data: PresentationData | undefined): boolean {
  return (data?.draws ?? []).some((draw) => draw.order !== null && draw.entries.some((entry) => entry.revealedAt === null && entry.status !== 'skipped'));
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** How the caller supplies names. Either function may return a placeholder when a name must not be shown. */
export interface Names {
  /** The presenter at this place in the draw's entries. */
  entry(index: number): string;
  /** A student by roster id. */
  student(id: string): string;
}

/** Everyone a reveal passed over, with the reason. Names are not included: the caller looks them up if it may show them. */
export function passedOver(event: DrawEvent): { entry: number; reason: PassOverReason }[] {
  const passed = event.t === 'revealed' ? event.f?.passed : undefined;
  if (typeof passed !== 'string' || passed === '') return [];
  return passed.split(' ').map((pair) => {
    const [entry, code] = pair.split(':').map(Number);
    return { entry, reason: PASS_OVER_BY_CODE[code] };
  });
}

/** "2 passed over: 1 absent today, 1 held to a later meeting". Counts and reasons only, never names. */
export function passedOverSummary(event: DrawEvent): string {
  const passed = passedOver(event);
  if (passed.length === 0) return '';
  const counts = new Map<PassOverReason, number>();
  for (const { reason } of passed) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return `${passed.length} passed over: ${[...counts].map(([reason, count]) => `${count} ${PASS_OVER_LABEL[reason]}`).join(', ')}`;
}

const EVENT_SHORT_LABEL: Record<EventKind, string> = {
  drawn: 'Draw the order',
  redrawn: 'Redraw',
  revealed: 'Reveal',
  on_deck: 'On deck',
  done: 'Done',
  deferred: 'Defer',
  absent: 'Absent today',
  present: 'Present again',
  skipped: 'Skip',
  restored: 'Restore',
  added_later: 'Add to the end',
  excluded: 'Leave out',
  included: 'Put back in',
  schedule: 'Schedule change',
  archived: 'Archive',
  unarchived: 'Restore from archive',
  undo: 'Undo',
};

const field = (event: DrawEvent, key: string): unknown => event.f?.[key];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Who an event is about, or '' when it is not about one student. */
function subject(event: DrawEvent, names: Names): string {
  if (event.t === 'added_later' || event.t === 'excluded' || event.t === 'included') return names.student(text(field(event, 'studentId')));
  return event.e === undefined ? '' : names.entry(event.e);
}

/** A short label for a button: "Done (Ada Sample)", "Schedule change". */
export function eventLabel(event: DrawEvent, names: Names): string {
  const who = subject(event, names);
  return who ? `${EVENT_SHORT_LABEL[event.t]} (${who})` : EVENT_SHORT_LABEL[event.t];
}

/** What pressing Undo would reverse, and what the teacher should know before pressing it. */
export function undoLabel(event: DrawEvent, names: Names): { label: string; caution: string } {
  return {
    label: `Undo: ${eventLabel(event, names)}`,
    caution: event.t === 'revealed' || event.t === 'on_deck' ? 'Students may already have seen this name.' : '',
  };
}

function scheduleSentence(event: DrawEvent): string {
  const parts: string[] = [];
  if (field(event, 'timing') !== undefined) parts.push('The timing was changed.');
  const meeting = field(event, 'meeting') as { date?: DateKey; state?: string } | undefined;
  if (meeting && typeof meeting.date === 'string') {
    parts.push(meeting.state === 'skipped' ? `The meeting on ${meeting.date} was marked as skipped.` : `The meeting on ${meeting.date} was set.`);
  }
  const removed = text(field(event, 'remove'));
  if (removed) parts.push(`The meeting on ${removed} was removed.`);
  return parts.join(' ') || 'The schedule was changed.';
}

/** One full sentence for the record. */
export function describeEvent(event: DrawEvent, names: Names): string {
  const who = subject(event, names);
  switch (event.t) {
    case 'drawn':
      return 'The order was drawn.';
    case 'redrawn':
      return 'The order was redrawn. The earlier order is kept in the record.';
    case 'revealed': {
      const summary = passedOverSummary(event);
      return `${who} was revealed as the presenter.${summary ? ` ${summary}.` : ''}`;
    }
    case 'on_deck':
      return `${who} was shown as on deck.`;
    case 'done':
      return `${who} finished presenting on ${text(field(event, 'on'))}.`;
    case 'deferred': {
      const hold = text(field(event, 'notBefore'));
      const to = field(event, 'to');
      if (hold) return `${who} was moved to a later meeting, not before ${hold}.`;
      return typeof to === 'number' ? `${who} was moved to place ${to + 1} in the order.` : `${who} was deferred.`;
    }
    case 'absent':
      return `${who} was marked absent for ${text(field(event, 'on'))}.`;
    case 'present':
      return `${who} was marked present again for ${text(field(event, 'on'))}.`;
    case 'skipped':
      return `${who} will not present in this draw (${SKIP_REASON_LABEL[field(event, 'why') as SkipReason] ?? 'no reason recorded'}).`;
    case 'restored':
      return `${who} was put back in the order.`;
    case 'added_later':
      return `${who} was added to the end of the order.`;
    case 'excluded': {
      const until = text(field(event, 'backOn'));
      const reason = EXCLUSION_REASON_LABEL[field(event, 'why') as ExclusionReason] ?? 'no reason recorded';
      return `${who} was left out of this draw (${reason})${until ? `, back on ${until}` : ''}.`;
    }
    case 'included':
      return `${who} was put back into this draw.`;
    case 'schedule':
      return scheduleSentence(event);
    case 'archived':
      return 'The draw was archived.';
    case 'unarchived':
      return 'The draw was restored from the archive.';
    case 'undo':
      return `Action ${event.u ?? '?'} was undone.`;
  }
}

// ---------------------------------------------------------------------------
// Capacity
// ---------------------------------------------------------------------------

export interface StatusLine {
  /** 'info' is shown small. 'notice' is a banner. 'stop' means something is refused. */
  tone: 'info' | 'notice' | 'stop';
  text: string;
  /** True when "Continue in a new class" should be offered beside the line. */
  offerContinue: boolean;
}

/** The one line a teacher sees about how full a class's presentation history is. */
export function capacityLine(usage: PresentationUsage): StatusLine {
  const percent = Math.min(100, Math.floor(usage.fraction * 100));
  if (usage.level === 'full' || usage.openWorkLimitReached) {
    return {
      tone: 'stop',
      text:
        usage.level === 'full'
          ? "This class's presentation history is full. Continue in a new class: every order and record here is kept."
          : 'This class is holding as much unfinished presentation work as can be carried into a new class. Nothing more can be added here. Continue in a new class to add more.',
      offerContinue: true,
    };
  }
  if (usage.level === 'new_work_refused') {
    return {
      tone: 'stop',
      text: `This class's presentation history is ${percent}% full. New draws and redraws are not available here. Finish the current draws, or continue in a new class.`,
      offerContinue: true,
    };
  }
  if (usage.level === 'warn') {
    return {
      tone: 'notice',
      text: `This class's presentation history is ${percent}% full. You can keep working. When it fills up you will continue in a new class; nothing is deleted.`,
      offerContinue: true,
    };
  }
  return { tone: 'info', text: `Presentation history: ${percent}% used.`, offerContinue: false };
}

// ---------------------------------------------------------------------------
// After "continue in a new class"
// ---------------------------------------------------------------------------

/**
 * Where a class stands after its presentations were continued elsewhere.
 * - continued: the new class is here.
 * - missing_unchanged: the new class is not here, and this class has not changed since it was continued.
 * - missing_changed: the new class is not here, and this class's roster, settings or ring weights have changed since.
 * - blocked: a different class is where the new class was going.
 */
export type ContinuationState = 'not_continued' | 'continued' | 'missing_unchanged' | 'missing_changed' | 'blocked';

export type ContinuationChoice = 'open_new_class' | 'put_it_back' | 'create_again' | 'create_from_current' | 'reopen_here';

export const CONTINUATION_CHOICE_LABEL: Record<ContinuationChoice, string> = {
  open_new_class: 'Open the class they continued in',
  put_it_back: 'Put it back from Recovery',
  create_again: 'Create it again, exactly as it was',
  create_from_current: 'Create it from this class as it is now',
  reopen_here: 'Reopen presentations here',
};

export interface ContinuationWording {
  message: string;
  /** In the order they should be offered. Nothing here is done without the teacher choosing it. */
  choices: ContinuationChoice[];
}

/**
 * What to tell the teacher, and which ways forward to offer.
 * `canReopen` says whether storage would accept a reopening right now.
 */
export function describeContinuation(
  state: ContinuationState,
  details: { on?: DateKey; newClassName?: string; otherClassName?: string; canReopen?: boolean } = {}
): ContinuationWording {
  const reopen: ContinuationChoice[] = details.canReopen ? ['reopen_here'] : [];
  const when = details.on ? ` on ${details.on}` : '';
  switch (state) {
    case 'not_continued':
      return { message: '', choices: [] };
    case 'continued':
      return {
        message: `Presentations continued in "${details.newClassName ?? 'a new class'}"${when}. The record here is kept and can no longer change.`,
        choices: ['open_new_class'],
      };
    case 'missing_unchanged':
      return {
        message: `The class these presentations continued in${when} is no longer in this browser. Nothing has changed in this class since then.`,
        choices: ['put_it_back', 'create_again', ...reopen],
      };
    case 'missing_changed':
      return {
        message: `The class these presentations continued in${when} is no longer in this browser, and this class's roster, settings or ring weights have changed since then. It cannot be rebuilt as it was. Nothing is created unless you choose it.`,
        choices: ['put_it_back', 'create_from_current', ...reopen],
      };
    case 'blocked':
      return {
        message: `A different class${details.otherClassName ? `, "${details.otherClassName}",` : ''} is where the continuation was going. Nothing was overwritten.`,
        choices: reopen,
      };
  }
}

/** Shown in place of "Reopen presentations here" when storage would refuse it. */
export const REOPEN_NOT_AVAILABLE = "This class's presentation history is too full to be reopened here.";

/**
 * Exactly what "Continue in a new class" will do, for the confirmation.
 * The new class's final name is decided by storage, so it is described, not promised.
 */
export function continueSteps(className: string): string[] {
  return [
    `A new class is created, named "${className} (continued)" (with a number added if that name is taken), with the same students, settings and ring weights.`,
    'Presenters who have not finished keep their place and their state in the new class. Nothing is reshuffled.',
    'Finished draws and the full record stay in this class.',
    "This class's presentations become read-only.",
    'The wheel, the roster and the spins in this class keep working.',
  ];
}

// ---------------------------------------------------------------------------
// When nothing can be changed
// ---------------------------------------------------------------------------

/**
 * For a class whose stored presentation record does not check out. One
 * damaged draw stops every presentation change in the class, because storage
 * checks the whole record before each write.
 */
export function damagedNotice(problem: string): string[] {
  return [
    `The presentation record stored for this class does not check out. ${problem}`,
    "Nothing was changed, and nothing in this class's presentations can be changed until the record is restored.",
    'To restore it, use Recovery on the Classes page, or restore a backup file.',
    'The wheel, the roster and the spin history are not affected.',
  ];
}

// ---------------------------------------------------------------------------
// The class log
// ---------------------------------------------------------------------------

/** One full sentence for a class-level entry. `student` is supplied by the caller, as with events. */
export function describeClassLogEntry(entry: ClassLogEntry, names: Pick<Names, 'student'>): string {
  switch (entry.t) {
    case 'not_presenting':
      return `${names.student(entry.studentId)} was marked as not presenting in this class (${INACTIVE_REASON_LABEL[entry.reason] ?? 'no reason recorded'}).`;
    case 'presenting':
      return `${names.student(entry.studentId)} was marked as presenting in this class again.`;
    case 'moved':
      return `Presentations were continued in a new class on ${entry.on}.`;
    case 'reopened':
      return 'Presentations were reopened in this class.';
  }
}

// ---------------------------------------------------------------------------
// The student display, Peek and the record export
// ---------------------------------------------------------------------------

/** Everything the student display can say. It never says anything else, and it names only revealed presenters. */
export const DISPLAY_TEXT = {
  presenting: 'Presenting now',
  onDeck: 'On deck',
  begin: 'Presentations will begin shortly',
  between: 'Next presenter coming up',
  finished: 'All presentations are complete',
  paused: 'Presentations are paused',
  notConnected: 'This display is not showing a presentation. Open it from the Run view on the Presentations page.',
  noStorage: "This display cannot read this browser's storage. Mirror the Run view instead, and do not hold Peek while it is mirrored.",
  unreadable: 'The display cannot read the presentation right now. It will try again.',
  damaged: 'The presentation record could not be read. Nothing is shown.',
} as const;

/** "Presentation 7 of 24": the next one, counting those done. */
export function displayProgress(done: number, total: number, presenting: boolean): string {
  if (total === 0) return '';
  const current = Math.min(total, done + (presenting ? 1 : 0));
  return presenting ? `Presentation ${current} of ${total}` : `${done} of ${total} done`;
}

/** Shown with Peek, on top of the teacher-only warning. */
export const PEEK_MIRROR_WARNING = 'Do not use Peek while this screen is mirrored to the projector.';

/** What the record export is, and what it is not. */
export const RECORD_CSV_NOTE =
  'A classroom record to read or print: who presented, in what order, and what happened. It is not a backup. RingWheel cannot restore anything from it.';
