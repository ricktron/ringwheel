/**
 * What the teacher console shows, checked without a browser.
 *
 * The rule that matters most: the Run view is the one teacher view fit for
 * mirroring, so nothing it is given may contain the name of a presenter the
 * class has not been shown, whatever has happened in the draw.
 * Every name is invented.
 */
import { describe, expect, it } from 'vitest';
import { describeFailure, notSavedLine, STALE_NOTICE } from '../../src/components/present/failure';
import {
  UNREVEALED_PRESENTER,
  UNREVEALED_STUDENT,
  allNames,
  listRows,
  longDate,
  meetingLine,
  nextMeetingDate,
  peopleRows,
  reasonCounts,
  revealedNames,
  rosterLabels,
  runView,
  scheduleSentences,
  scheduleSummary,
  shortDate,
  timingSentence,
  titleOf,
  weekdayOf,
} from '../../src/components/present/view';
import { ContinuationChangedError, ContinuationConflictError } from '../../src/data/local/presentations';
import { StoreConflictError, StoreMissingError } from '../../src/data/local/store';
import { act } from '../../src/presentation/actions';
import { PresentationCapacityError } from '../../src/presentation/capacity';
import { drawOrder, newDraft } from '../../src/presentation/draw';
import { REOPEN_NOT_AVAILABLE, continueSteps, damagedNotice, describeClassLogEntry, undoLabel } from '../../src/presentation/describe';
import { lastUndoable } from '../../src/presentation/replay';
import { planSchedule } from '../../src/presentation/schedule';
import { PresentationError, nextDay, type PresentationDraw } from '../../src/presentation/types';
import { PresentationInvalidError, PresentationMovedError } from '../../src/presentation/validate';
import { createRng } from '../../src/utils/spin-engine';
import { drawnDraw, richDraw, runActions } from './faults';
import { DAY, NAMES, SEED, T0, pickAction, rosterOf, ticker } from './random-actions';

const roster = rosterOf(8);
const ctx = (today = DAY) => ({ roster, inactive: [], today });

/** Names of everyone the class has not been shown: unrevealed presenters, and roster students who are not in the draw. */
function unrevealed(draw: PresentationDraw): string[] {
  const shown = new Set(draw.entries.filter((entry) => entry.revealedAt !== null).map((entry) => entry.studentId));
  return roster.filter((student) => !shown.has(student.id)).map((student) => student.name);
}

describe('the Run view never holds an unrevealed name', () => {
  it('holds none through 6,000 random actions, including absences, deferrals, skips, exclusions, late additions and undos', () => {
    let steps = 0;
    let withUndoOfHidden = 0;
    let withPassedOver = 0;
    for (const seed of ['console-a', 'console-b', 'console-c', 'console-d', 'console-e', 'console-f']) {
      const rng = createRng(seed);
      const tick = ticker();
      let draw = drawnDraw(6);
      let today = DAY;
      for (let i = 0; i < 1000; i++) {
        if (i % 120 === 119) today = nextDay(today);
        const context = ctx(today);
        const action = pickAction(draw, context, rng);
        if (!action) break;
        draw = act(draw, action, { ...context, at: tick() });
        const view = runView(draw, roster, context);
        const text = JSON.stringify(view);
        for (const name of unrevealed(draw)) expect(text, `step ${i} of ${seed} after ${action.type}`).not.toContain(name);
        // The name it does show is the presenter the class is looking at.
        const presenting = draw.entries.find((entry) => entry.status === 'presenting');
        expect(view.presentingName).toBe(presenting ? (roster.find((s) => s.id === presenting.studentId)?.name ?? presenting.nameAtDraw) : null);
        if (view.undo && (view.undo.label.includes(UNREVEALED_PRESENTER) || view.undo.label.includes(UNREVEALED_STUDENT))) withUndoOfHidden++;
        if (/passed over|available right now \(/.test(view.nextLine)) withPassedOver++;
        steps++;
      }
    }
    expect(steps).toBeGreaterThan(5000);
    // The cases that could leak a name were actually reached.
    expect(withUndoOfHidden).toBeGreaterThan(100);
    expect(withPassedOver).toBeGreaterThan(100);
  }, 60000);

  it('names the presenter once revealed, and takes the name away again when the reveal is undone', () => {
    let draw = drawnDraw(6);
    const first = draw.sequence[0];
    const name = roster.find((s) => s.id === draw.entries[first].studentId)!.name;
    expect(JSON.stringify(runView(draw, roster, ctx()))).not.toContain(name);

    draw = runActions(draw, [{ type: 'reveal', entry: first }]);
    const shown = runView(draw, roster, ctx());
    expect(shown.presentingName).toBe(name);
    expect(shown.state).toBe('presenting');
    expect(shown.undo).toEqual({ event: 2, label: `Undo: Reveal (${name})`, caution: 'Students may already have seen this name.' });

    draw = runActions(draw, [{ type: 'undo', event: 2 }]);
    const after = runView(draw, roster, ctx());
    expect(after.presentingName).toBeNull();
    expect(JSON.stringify(after)).not.toContain(name);
  });

  it('labels Undo with a placeholder when the action was about someone who has not been revealed', () => {
    let draw = drawnDraw(6);
    const hidden = draw.sequence[3];
    draw = runActions(draw, [{ type: 'absent', entry: hidden }]);
    const view = runView(draw, roster, ctx());
    expect(view.undo?.label).toBe(`Undo: Absent today (${UNREVEALED_PRESENTER})`);
    // The record, which is teacher-only, is given the real name for the same event.
    const event = lastUndoable(draw.events, draw.base!.at)!;
    expect(undoLabel(event, allNames(draw, roster)).label).toBe(`Undo: Absent today (${draw.entries[hidden].nameAtDraw})`);

    draw = runActions(draw, [{ type: 'add_later', studentId: 's07' }]);
    expect(runView(draw, roster, ctx()).undo?.label).toBe(`Undo: Add to the end (${UNREVEALED_STUDENT})`);
    draw = runActions(draw, [{ type: 'exclude', studentId: 's08', reason: 'excused', backOn: null }]);
    expect(runView(draw, roster, ctx()).undo?.label).toBe(`Undo: Leave out (${UNREVEALED_STUDENT})`);
  });

  it('says who is next in counts and reasons only', () => {
    let draw = drawnDraw(6);
    expect(runView(draw, roster, ctx()).nextLine).toBe('The next presenter is ready.');
    const [a, b, c, d, e, f] = draw.sequence;
    draw = runActions(draw, [{ type: 'absent', entry: a }, { type: 'defer', entry: b, how: 'next_meeting' }]);
    const view = runView(draw, roster, ctx());
    expect(view.nextEntry).toBe(c);
    expect(view.nextLine).toBe('The next presenter is ready. 2 presenters ahead of them will be passed over: 1 absent today, 1 held to a later meeting.');

    draw = runActions(draw, [c, d, e, f].map((entry) => ({ type: 'absent' as const, entry })));
    const stuck = runView(draw, roster, ctx());
    expect(stuck.nextEntry).toBeNull();
    expect(stuck.nextLine).toBe('Nobody is available right now (5 absent today, 1 held to a later meeting).');
    for (const name of NAMES.slice(0, 8)) expect(stuck.nextLine).not.toContain(name);
    // Tomorrow the absences are over, with nothing written to end them.
    expect(runView(draw, roster, ctx('2026-12-02')).nextEntry).toBe(a);
  });

  it('reports progress, completions today, the finished state and an archived draw', () => {
    let draw = drawnDraw(3);
    const [a, b, c] = draw.sequence;
    draw = runActions(draw, [{ type: 'reveal', entry: a }, { type: 'done', entry: a }, { type: 'skip', entry: b, reason: 'other' }]);
    expect(runView(draw, roster, ctx()).progressLine).toBe('1 of 2 done. 1 presented today.');
    expect(runView(draw, roster, ctx('2026-12-02')).progressLine).toBe('1 of 2 done. 0 presented today.');
    expect(runView(draw, roster, ctx()).state).toBe('between');

    const archived = runActions(draw, [{ type: 'archive' }]);
    expect(runView(archived, roster, ctx())).toMatchObject({ state: 'archived', nextEntry: null, nextLine: 'This draw is archived. Restore it from the archive to continue.' });

    draw = runActions(draw, [{ type: 'reveal', entry: c }, { type: 'done', entry: c }]);
    expect(runView(draw, roster, ctx())).toMatchObject({ state: 'finished', nextEntry: null, nextLine: 'All presentations are complete.', done: 2, total: 2 });
  });

  it('shows the roster\'s current spelling of a revealed name, and the name at the draw once the student is off the roster', () => {
    let draw = drawnDraw(4);
    const first = draw.sequence[0];
    draw = runActions(draw, [{ type: 'reveal', entry: first }]);
    const id = draw.entries[first].studentId;
    const renamed = roster.map((student) => (student.id === id ? { ...student, name: 'Corrected Spelling' } : student));
    expect(runView(draw, renamed, { roster: renamed, inactive: [], today: DAY }).presentingName).toBe('Corrected Spelling');
    const without = roster.filter((student) => student.id !== id);
    expect(runView(draw, without, { roster: without, inactive: [], today: DAY }).presentingName).toBe(draw.entries[first].nameAtDraw);
  });
});

describe('names', () => {
  it('never puts an email on the Run view: two students with one name are shown as written, and told apart by a number in the list', () => {
    const twins = [
      { id: 's01', name: 'Kit Fictional', email: 'kit.one@school.invalid' },
      { id: 's02', name: 'Kit Fictional', email: 'kit.two@school.invalid' },
      { id: 's03', name: 'Lee Imaginary', email: 'lee@school.invalid' },
    ];
    const context = { roster: twins, inactive: [], today: DAY };
    let draw = drawOrder(newDraft('d1', 'Biome talks', T0), { roster: twins, inactive: [], seed: SEED, at: T0 });
    const tick = ticker();
    // Reveal and finish everyone, looking at the Run view and the list at every step.
    for (let step = 0; step < 6; step++) {
      const presenting = draw.entries.findIndex((entry) => entry.status === 'presenting');
      const next = runView(draw, twins, context).nextEntry;
      if (presenting < 0 && next === null) break;
      draw = act(draw, presenting >= 0 ? { type: 'done', entry: presenting } : { type: 'reveal', entry: next as number }, { ...context, at: tick() });
      const view = runView(draw, twins, context);
      expect(JSON.stringify(view)).not.toMatch(/@|school\.invalid/);
      expect(JSON.stringify(listRows(draw, twins, DAY))).not.toMatch(/@|school\.invalid/);
      if (view.presentingName) expect(['Kit Fictional', 'Lee Imaginary']).toContain(view.presentingName);
      if (view.undo) expect(view.undo.label).toMatch(/^Undo: (Reveal|Done) \((Kit Fictional|Lee Imaginary)\)$/);
    }
    expect(draw.status).toBe('finished');
    expect(listRows(draw, twins, DAY).map((row) => row.name)).toEqual(['Kit Fictional (1)', 'Kit Fictional (2)', 'Lee Imaginary']);
    // The teacher-only screens are given the email, to tell the two apart.
    expect(allNames(draw, twins).student('s02')).toBe('Kit Fictional (kit.two@school.invalid)');
    expect(revealedNames(draw, twins).student('s02')).toBe('Kit Fictional');
  });

  it('gives two students with the same name their email, or a number', () => {
    const labels = rosterLabels([
      { id: 'a', name: 'Kit Fictional', email: 'kit.one@school.invalid' },
      { id: 'b', name: 'Kit Fictional', email: '' },
      { id: 'c', name: 'Lee Imaginary', email: 'lee@school.invalid' },
    ]);
    expect([...labels]).toEqual([
      ['a', 'Kit Fictional (kit.one@school.invalid)'],
      ['b', 'Kit Fictional (2)'],
      ['c', 'Lee Imaginary'],
    ]);
  });

  it('the mirrored view gets placeholders, the teacher-only view gets names', () => {
    const draw = richDraw();
    const safe = revealedNames(draw, roster);
    const all = allNames(draw, roster);
    draw.entries.forEach((entry, index) => {
      expect(all.entry(index)).toBe(roster.find((s) => s.id === entry.studentId)?.name);
      expect(safe.entry(index)).toBe(entry.revealedAt === null ? UNREVEALED_PRESENTER : all.entry(index));
    });
    expect(safe.student('s08')).toBe(UNREVEALED_STUDENT);
    expect(safe.entry(999)).toBe(UNREVEALED_PRESENTER);
    expect(all.student('nobody')).toBe('a student no longer on the roster');
  });

  it('never returns anything but text for a title', () => {
    expect(titleOf({ title: 'Biome talks' })).toBe('Biome talks');
    for (const bad of [undefined, null, 7, {}, [], '']) expect(titleOf({ title: bad })).toBe('A draw with no readable title');
  });
});

describe('the alphabetical list', () => {
  it('is in name order whatever the drawn order is, and carries no place in the order', () => {
    const draw = richDraw();
    const rows = listRows(draw, roster, DAY);
    expect(rows.map((row) => row.name)).toEqual([...rows.map((row) => row.name)].sort((a, b) => a.localeCompare(b)));
    expect(rows).toHaveLength(draw.entries.length);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['absentToday', 'entry', 'name', 'onRoster', 'open', 'status', 'statusText']);
      expect(row.statusText).not.toMatch(/\bplace\b|\bnext\b|\bfirst\b|\blast\b|\d+(st|nd|rd|th)\b/i);
    }
    // The drawn order really is different from the name order, so the check above means something.
    expect(draw.sequence.map((index) => draw.entries[index].nameAtDraw)).not.toEqual(rows.map((row) => row.name));
  });

  it('says in words what state each student is in', () => {
    let draw = drawnDraw(5);
    const [a, b, c, d] = draw.sequence;
    draw = runActions(draw, [
      { type: 'absent', entry: a },
      { type: 'defer', entry: b, how: 'next_meeting' },
      { type: 'skip', entry: c, reason: 'presented_another_way' },
      { type: 'reveal', entry: d },
    ]);
    const text = (entry: number) => listRows(draw, roster, DAY).find((row) => row.entry === entry)!;
    expect(text(a)).toMatchObject({ statusText: 'Waiting, absent today', absentToday: true, open: true });
    expect(text(b).statusText).toBe('Waiting, held until Tue, Dec 8');
    expect(text(c)).toMatchObject({ statusText: 'Will not present in this draw (Presented another way)', open: false });
    expect(text(d).statusText).toBe('Presenting now');
    // A student removed from the roster stays in the list under the name at the draw.
    const gone = roster.filter((student) => student.id !== draw.entries[a].studentId);
    expect(listRows(draw, gone, DAY).find((row) => row.entry === a)).toMatchObject({ onRoster: false, name: draw.entries[a].nameAtDraw });
  });

  it('holds to the next planned meeting after today, or to tomorrow when there is none', () => {
    const draw = drawnDraw(4);
    expect(nextMeetingDate(draw, '2026-12-01')).toBe('2026-12-08');
    expect(nextMeetingDate(draw, '2026-11-20')).toBe('2026-12-01');
    expect(nextMeetingDate(draw, '2026-12-08')).toBe('2026-12-09');
  });
});

describe('dates', () => {
  it('weekday arithmetic agrees with the calendar for every day across four years', () => {
    let date = '2024-01-01';
    for (let i = 0; i < 1500; i++) {
      const [y, m, d] = date.split('-').map(Number);
      expect(weekdayOf(date), date).toBe(new Date(Date.UTC(y, m - 1, d)).getUTCDay());
      date = nextDay(date);
    }
  });

  it('writes dates in words', () => {
    expect(longDate('2026-12-01')).toBe('Tuesday, December 1, 2026');
    expect(shortDate('2026-12-01')).toBe('Tue, Dec 1');
    expect(longDate('2028-02-29')).toBe('Tuesday, February 29, 2028');
  });
});

describe('schedule wording', () => {
  it('shows the arithmetic in a sentence', () => {
    expect(timingSentence({ minutesPerPresentation: 6, changeoverMinutes: 1, minutesAvailable: 45, breakMinutes: 0 })).toBe(
      '6 minutes each, 1 minute between, 45 minutes available: 6 presentations per meeting.'
    );
    expect(timingSentence({ minutesPerPresentation: 10, changeoverMinutes: 0, minutesAvailable: 50, breakMinutes: 5 })).toBe(
      '10 minutes each, 0 minutes between, 50 minutes available, 5 minutes of break: 4 presentations per meeting.'
    );
    expect(timingSentence({ minutesPerPresentation: 0, changeoverMinutes: 1, minutesAvailable: 45, breakMinutes: 0 })).toMatch(/: 0 presentations per meeting\.$/);
  });

  it('describes one meeting date', () => {
    const timing = { minutesPerPresentation: 5, changeoverMinutes: 1, minutesAvailable: 45, breakMinutes: 0 };
    expect(meetingLine(timing, { date: DAY, state: 'planned', minutesAvailable: null, fixedCount: null })).toBe('7 presentations fit (the usual minutes).');
    expect(meetingLine(timing, { date: DAY, state: 'planned', minutesAvailable: 20, fixedCount: null })).toBe('3 presentations fit (20 minutes on this date).');
    expect(meetingLine(timing, { date: DAY, state: 'planned', minutesAvailable: null, fixedCount: 1 })).toBe('1 presentation fits (a count you set).');
    expect(meetingLine(timing, { date: DAY, state: 'skipped', minutesAvailable: null, fixedCount: null })).toBe('Skipped: no presentations on this date.');
  });

  it('summarises the plan as counts that add up, with no name and no entry number', () => {
    let draw = drawnDraw(6);
    draw = runActions(draw, [
      { type: 'schedule', timing: { minutesAvailable: 11 } },
      { type: 'exclude', studentId: draw.entries[draw.sequence[5]].studentId, reason: 'excused', backOn: null },
    ]);
    const summary = scheduleSummary(draw, ctx());
    const plan = planSchedule(draw, ctx());
    expect(summary.perMeeting).toBe(2);
    expect(summary.meetings).toEqual([
      { date: '2026-12-01', slots: 2, presenters: 2 },
      { date: '2026-12-08', slots: 2, presenters: 2 },
    ]);
    expect(summary).toMatchObject({ waiting: 6, scheduled: 4, unscheduled: 1, blocked: 1, meetingsNeeded: 1 });
    expect(summary.scheduled + summary.unscheduled + summary.blocked).toBe(summary.waiting);
    expect(summary.unscheduled).toBe(plan.unscheduled.length);
    expect(JSON.stringify(summary)).not.toContain('entries');
    const sentences = scheduleSentences(summary);
    expect(sentences).toEqual([
      '6 presenters still to present. 2 presentations fit in a usual meeting.',
      '1 presenter does not fit in the dates entered. About 1 more meeting needed.',
      '1 presenter cannot be given a date right now (not on the roster, not presenting in this class, or left out of this draw with no return date).',
    ]);
    for (const name of NAMES) expect(sentences.join(' ')).not.toContain(name);
  });

  it('says when everyone fits, and when no dates are entered', () => {
    const draw = drawnDraw(6);
    expect(scheduleSentences(scheduleSummary(draw, ctx()))).toEqual([
      '6 presenters still to present. 7 presentations fit in a usual meeting.',
      'Everyone who can be given a date fits in the dates entered.',
    ]);
    expect(scheduleSentences(scheduleSummary(draw, ctx('2027-01-01')))[1]).toBe('No meeting dates from today on have been entered.');
  });

  it('counts reasons without naming anyone', () => {
    expect(reasonCounts(['absent', 'held', 'absent', 'not_on_roster'])).toBe('2 absent today, 1 held to a later meeting, 1 no longer on the roster');
    expect(reasonCounts([])).toBe('');
  });
});

describe('who is in a draw', () => {
  it('lists everyone on the roster and in the draw by name, and marks who joined later', () => {
    let draw = drawnDraw(6);
    const inDraw = draw.entries[draw.sequence[1]].studentId;
    draw = runActions(draw, [{ type: 'exclude', studentId: inDraw, reason: 'excused', backOn: '2026-12-08' }]);
    const inactive = [{ studentId: draw.entries[draw.sequence[2]].studentId, reason: 'teacher_choice' as const, since: '2026-12-01T00:00:00.000Z' }];
    const rows = peopleRows(draw, roster, { roster, inactive, today: DAY });
    expect(rows).toHaveLength(8);
    expect(rows.map((row) => row.name)).toEqual([...rows.map((row) => row.name)].sort((a, b) => a.localeCompare(b)));
    expect(rows.filter((row) => row.entry === null).map((row) => row.studentId).sort()).toEqual(['s07', 's08']);
    expect(rows.find((row) => row.studentId === inDraw)).toMatchObject({ passOver: 'excluded', exclusion: { reason: 'excused', backOn: '2026-12-08' } });
    expect(rows.find((row) => row.studentId === inactive[0].studentId)).toMatchObject({ passOver: 'not_presenting', notPresentingInClass: true });
    // A presenter who has left the roster is still listed, under the name at the draw.
    const left = draw.entries[draw.sequence[0]];
    const without = roster.filter((student) => student.id !== left.studentId);
    expect(peopleRows(draw, without, { roster: without, inactive: [], today: DAY }).find((row) => row.studentId === left.studentId)).toMatchObject({
      onRoster: false,
      name: left.nameAtDraw,
      passOver: 'not_on_roster',
    });
  });
});

describe('a press that was not stored', () => {
  it('always says NOT SAVED and that nothing was changed, with the reason', () => {
    const cases: [unknown, string, RegExp][] = [
      [new StoreConflictError(), 'stale', /changed in another tab or window\. Showing the current state\./],
      [new StoreMissingError(), 'missing', /no longer in this browser/],
      [new PresentationError('That presenter is not the one presenting now.'), 'refused', /not the one presenting now/],
      [new PresentationCapacityError('full'), 'capacity', /is full/],
      [new PresentationCapacityError('new_work'), 'capacity', /New draws and redraws are not available/],
      [new PresentationCapacityError('cannot_reopen'), 'capacity', /too full to be reopened/],
      [new PresentationMovedError(), 'moved', /continued in another class/],
      [new PresentationInvalidError(['The order does not match its seed.']), 'damaged', /would not be consistent/],
      [new ContinuationConflictError(), 'continuation', /Nothing was overwritten/],
      [new ContinuationChangedError(), 'continuation', /Nothing was created/],
      [new DOMException('The quota has been exceeded.', 'QuotaExceededError'), 'storage', /The browser could not save it \(The quota has been exceeded\.\)/],
      ['something odd', 'storage', /could not save it \(no reason was given\)/],
    ];
    for (const [error, kind, reason] of cases) {
      const failure = describeFailure(error);
      expect(failure.kind).toBe(kind);
      const line = notSavedLine(failure);
      expect(line.startsWith('NOT SAVED. Nothing was changed. ')).toBe(true);
      expect(line).toMatch(reason);
    }
    expect(STALE_NOTICE).toBe('This class changed in another tab or window. Showing the current state.');
  });
});

describe('wording added for the console', () => {
  it('states exactly what "Continue in a new class" does', () => {
    const steps = continueSteps('Period 3 Ecology');
    expect(steps).toHaveLength(5);
    expect(steps[0]).toContain('"Period 3 Ecology (continued)"');
    expect(steps[0]).toMatch(/same students, settings and ring weights/);
    expect(steps[1]).toMatch(/keep their place and their state/);
    expect(steps[2]).toMatch(/full record stay in this class/);
    expect(steps[3]).toMatch(/read-only/);
    expect(steps[4]).toMatch(/wheel, the roster and the spins in this class keep working/);
  });

  it('tells the truth about a damaged record: the whole class is read-only, and the wheel is not affected', () => {
    const lines = damagedNotice('The order does not match its seed.');
    expect(lines[0]).toBe('The presentation record stored for this class does not check out. The order does not match its seed.');
    expect(lines.join(' ')).toMatch(/Nothing was changed, and nothing in this class's presentations can be changed/);
    expect(lines.join(' ')).toMatch(/Recovery on the Classes page, or restore a backup file/);
    expect(lines.join(' ')).toMatch(/wheel, the roster and the spin history are not affected/);
  });

  it('has a sentence for every class-level entry, and prints only the name it is given', () => {
    const names = { student: (id: string) => `[${id}]` };
    expect(describeClassLogEntry({ n: 1, at: '', t: 'not_presenting', studentId: 's01', reason: 'left_the_class' }, names)).toBe('[s01] was marked as not presenting in this class (Left the class).');
    expect(describeClassLogEntry({ n: 2, at: '', t: 'presenting', studentId: 's01' }, names)).toBe('[s01] was marked as presenting in this class again.');
    expect(describeClassLogEntry({ n: 3, at: '', t: 'moved', classId: 'c2', on: '2026-12-01', classRev: 4 }, names)).toBe('Presentations were continued in a new class on 2026-12-01.');
    expect(describeClassLogEntry({ n: 4, at: '', t: 'reopened' }, names)).toBe('Presentations were reopened in this class.');
    expect(REOPEN_NOT_AVAILABLE).toBe("This class's presentation history is too full to be reopened here.");
  });
});
