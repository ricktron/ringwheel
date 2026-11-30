/**
 * The wording module: every code has words, every event has a sentence, and
 * no name is printed unless the caller supplied it.
 */
import { describe, expect, it } from 'vitest';
import { drawOrder, newDraft } from '../../src/presentation/draw';
import {
  BACKUP_CONTAINS_ORDER,
  CONTINUATION_CHOICE_LABEL,
  DRAW_STATUS_LABEL,
  ENTRY_STATUS_LABEL,
  EXCLUSION_REASON_LABEL,
  HIDDEN_NOT_LOCKED,
  INACTIVE_REASON_LABEL,
  MIRROR_NOTE,
  DISPLAY_TEXT,
  PEEK_MIRROR_WARNING,
  PASS_OVER_LABEL,
  PRESENT_SCREENS,
  SKIP_REASON_LABEL,
  TEACHER_ONLY_WARNING,
  capacityLine,
  describeContinuation,
  describeEvent,
  eventLabel,
  holdsUnrevealedOrder,
  passedOver,
  passedOverSummary,
  screenNotice,
  undoLabel,
  type ContinuationState,
  type Names,
  type PresentScreen,
} from '../../src/presentation/describe';
import { PASS_OVER } from '../../src/presentation/eligibility';
import { EXCLUSION_REASONS, INACTIVE_REASONS, SKIP_REASONS, type DrawEvent, type EventKind, type PresentationDraw } from '../../src/presentation/types';
import { dataWith, drawnDraw, runActions } from './faults';
import { NAMES, SEED, T0, rosterOf } from './random-actions';

/** Names as a caller that must not show them would supply them. */
const hidden: Names = { entry: () => '[a presenter]', student: () => '[a student]' };
const shown = (draw: PresentationDraw): Names => ({
  entry: (index) => draw.entries[index]?.nameAtDraw ?? '?',
  student: (id) => rosterOf(8).find((s) => s.id === id)?.name ?? '?',
});

/** One draw whose history holds every kind of event. */
function everything(): PresentationDraw {
  const roster = rosterOf(6);
  let draw = drawOrder(newDraft('d1', 'Biome talks', T0), { roster, inactive: [], seed: SEED, at: T0 });
  draw = drawOrder(draw, { roster, inactive: [], seed: 'fedcba9876543210', at: T0 });
  const [a, b, c, d, e] = draw.sequence;
  return runActions(draw, [
    { type: 'absent', entry: a },
    { type: 'reveal', entry: b },
    { type: 'on_deck', entry: c },
    { type: 'done', entry: b },
    { type: 'present', entry: a },
    { type: 'defer', entry: d, how: 'end' },
    { type: 'defer', entry: e, how: 'next_meeting' },
    { type: 'skip', entry: e, reason: 'presented_another_way' },
    { type: 'restore', entry: e },
    { type: 'add_later', studentId: 's07' },
    { type: 'exclude', studentId: 's08', reason: 'excused', backOn: '2026-12-08' },
    { type: 'include', studentId: 's08' },
    { type: 'schedule', timing: { minutesAvailable: 50 } },
    { type: 'schedule', meeting: { date: '2026-12-15', state: 'skipped', minutesAvailable: null, fixedCount: null } },
    { type: 'schedule', remove: '2026-12-15' },
    { type: 'archive' },
    { type: 'unarchive' },
    { type: 'undo', event: 19 },
  ]);
}

const ALL_KINDS: EventKind[] = ['drawn', 'redrawn', 'revealed', 'on_deck', 'done', 'deferred', 'absent', 'present', 'skipped', 'restored', 'added_later', 'excluded', 'included', 'schedule', 'archived', 'unarchived', 'undo'];

describe('labels', () => {
  it('every status and every fixed reason has words', () => {
    expect(Object.keys(DRAW_STATUS_LABEL).sort()).toEqual(['archived', 'draft', 'finished', 'in_progress', 'ready']);
    expect(Object.keys(ENTRY_STATUS_LABEL).sort()).toEqual(['done', 'on_deck', 'presenting', 'skipped', 'waiting']);
    expect(Object.keys(INACTIVE_REASON_LABEL).sort()).toEqual([...INACTIVE_REASONS].sort());
    expect(Object.keys(EXCLUSION_REASON_LABEL).sort()).toEqual([...EXCLUSION_REASONS].sort());
    expect(Object.keys(SKIP_REASON_LABEL).sort()).toEqual([...SKIP_REASONS].sort());
    expect(Object.keys(PASS_OVER_LABEL).sort()).toEqual(Object.keys(PASS_OVER).sort());
    for (const table of [DRAW_STATUS_LABEL, ENTRY_STATUS_LABEL, INACTIVE_REASON_LABEL, EXCLUSION_REASON_LABEL, SKIP_REASON_LABEL, PASS_OVER_LABEL, CONTINUATION_CHOICE_LABEL]) {
      for (const label of Object.values(table)) expect(label.trim().length).toBeGreaterThan(2);
    }
  });
});

describe('events', () => {
  const draw = everything();

  it('the test history really holds every kind of event', () => {
    expect([...new Set(draw.events.map((event) => event.t))].sort()).toEqual([...ALL_KINDS].sort());
  });

  it('every event has one complete sentence and a short label', () => {
    for (const event of draw.events) {
      const sentence = describeEvent(event, shown(draw));
      expect(sentence, event.t).toMatch(/^[A-Z].*\.$/);
      expect(sentence, event.t).not.toMatch(/undefined|null|NaN|\?/);
      expect(eventLabel(event, shown(draw)), event.t).not.toMatch(/undefined|null/);
    }
  });

  it('says what happened in plain words', () => {
    const by = (kind: EventKind, nth = 0) => describeEvent(draw.events.filter((event) => event.t === kind)[nth], shown(draw));
    const name = (index: number) => draw.entries[index].nameAtDraw;
    const [a, b, , d, e] = drawOrder(drawOrder(newDraft('d1', 'x', T0), { roster: rosterOf(6), inactive: [], seed: SEED, at: T0 }), { roster: rosterOf(6), inactive: [], seed: 'fedcba9876543210', at: T0 }).sequence;
    expect(by('drawn')).toBe('The order was drawn.');
    expect(by('redrawn')).toBe('The order was redrawn. The earlier order is kept in the record.');
    expect(by('revealed')).toBe(`${name(b)} was revealed as the presenter. 1 passed over: 1 absent today.`);
    expect(by('done')).toBe(`${name(b)} finished presenting on 2026-12-01.`);
    expect(by('absent')).toBe(`${name(a)} was marked absent for 2026-12-01.`);
    expect(by('present')).toBe(`${name(a)} was marked present again for 2026-12-01.`);
    expect(by('deferred', 0)).toBe(`${name(d)} was moved to place 6 in the order.`);
    const hold = draw.events.filter((event) => event.t === 'deferred')[1].f?.notBefore as string;
    expect(hold).toMatch(/^2026-12-\d\d$/);
    expect(by('deferred', 1)).toBe(`${name(e)} was moved to a later meeting, not before ${hold}.`);
    expect(by('skipped')).toBe(`${name(e)} will not present in this draw (Presented another way).`);
    expect(by('restored')).toBe(`${name(e)} was put back in the order.`);
    expect(by('added_later')).toBe('Gus Madeup was added to the end of the order.');
    expect(by('excluded')).toBe('Hal Nobody was left out of this draw (Excused), back on 2026-12-08.');
    expect(by('included')).toBe('Hal Nobody was put back into this draw.');
    expect(by('schedule', 0)).toBe('The timing was changed.');
    expect(by('schedule', 1)).toBe('The meeting on 2026-12-15 was marked as skipped.');
    expect(by('schedule', 2)).toBe('The meeting on 2026-12-15 was removed.');
    expect(by('undo')).toBe('Action 19 was undone.');
  });

  it('never prints a name the caller did not supply', () => {
    const everyName = new RegExp(NAMES.join('|'));
    for (const event of draw.events) {
      expect(describeEvent(event, hidden), event.t).not.toMatch(everyName);
      expect(eventLabel(event, hidden), event.t).not.toMatch(everyName);
      expect(passedOverSummary(event), event.t).not.toMatch(everyName);
    }
  });

  it('a reveal lists who was passed over as places and reasons, and summarises them as counts only', () => {
    const reveal = draw.events.find((event) => event.t === 'revealed') as DrawEvent;
    const absentFirst = draw.events.find((event) => event.t === 'absent') as DrawEvent;
    expect(passedOver(reveal)).toEqual([{ entry: absentFirst.e, reason: 'absent' }]);
    expect(passedOverSummary(reveal)).toBe('1 passed over: 1 absent today');
    const two = { ...reveal, f: { passed: '3:5 1:4 2:5' } };
    expect(passedOver(two)).toEqual([{ entry: 3, reason: 'absent' }, { entry: 1, reason: 'held' }, { entry: 2, reason: 'absent' }]);
    expect(passedOverSummary(two)).toBe('3 passed over: 2 absent today, 1 held to a later meeting');
    expect(passedOverSummary({ ...reveal, f: {} })).toBe('');
  });

  it('Undo names what it will reverse, and warns when the class may already have seen a name', () => {
    const done = draw.events.find((event) => event.t === 'done') as DrawEvent;
    const reveal = draw.events.find((event) => event.t === 'revealed') as DrawEvent;
    expect(undoLabel(done, shown(draw))).toEqual({ label: `Undo: Done (${draw.entries[done.e as number].nameAtDraw})`, caution: '' });
    expect(undoLabel(reveal, shown(draw)).caution).toBe('Students may already have seen this name.');
    expect(undoLabel(draw.events.find((event) => event.t === 'archived') as DrawEvent, shown(draw)).label).toBe('Undo: Archive');
  });
});

describe('projector wording', () => {
  const screens = Object.keys(PRESENT_SCREENS) as PresentScreen[];

  it('the student display is the projector view; any wording about mirroring the Run view carries the Peek condition', () => {
    // Every sentence the app can show that talks about mirroring or the projector, checked in one place.
    const sentences = [MIRROR_NOTE, TEACHER_ONLY_WARNING, screenNotice('home'), ...Object.values(DISPLAY_TEXT), PEEK_MIRROR_WARNING];
    for (const sentence of sentences) {
      if (/Run view/.test(sentence) && /mirror/i.test(sentence)) expect(sentence, sentence).toMatch(/Peek/);
      expect(sentence, sentence).not.toMatch(/safe/i);
    }
    expect(MIRROR_NOTE).toMatch(/For the projector, use the student display\./);
    expect(screenNotice('setup')).toMatch(/For the projector, use the student display/);
    expect(screens.filter((screen) => PRESENT_SCREENS[screen].audience === 'mirror_ok')).toEqual(['run']);
    expect(screens.filter((screen) => PRESENT_SCREENS[screen].audience === 'projector')).toEqual(['display']);
    expect(screens.filter((screen) => PRESENT_SCREENS[screen].audience === 'teacher').sort()).toEqual(['eligibility', 'home', 'peek', 'record', 'schedule', 'setup']);
  });

  it('a screen that shows unrevealed names is never fit for mirroring, and carries the explicit warning', () => {
    for (const screen of screens) {
      const { audience, showsUnrevealedOrder } = PRESENT_SCREENS[screen];
      if (!showsUnrevealedOrder) continue;
      expect(audience, screen).toBe('teacher');
      expect(screenNotice(screen), screen).toBe(TEACHER_ONLY_WARNING);
    }
    expect(screens.filter((screen) => PRESENT_SCREENS[screen].showsUnrevealedOrder).sort()).toEqual(['peek', 'record']);
    expect(TEACHER_ONLY_WARNING).toMatch(/Do not show it on the projector/);
  });

  it('no teacher screen is described as safe, and the Run view claims only what is true of it', () => {
    for (const screen of screens) {
      if (PRESENT_SCREENS[screen].audience === 'teacher') expect(screenNotice(screen), screen).not.toMatch(/safe|projector-ready|can be shown/i);
    }
    expect(screenNotice('run')).toBe(MIRROR_NOTE);
    expect(MIRROR_NOTE).toBe('This view shows only names you have revealed, except while you hold Peek. For the projector, use the student display.');
    expect(screenNotice('home')).toBe('Teacher screen. For the projector, use the student display: open it from the Run view.');
    expect(screenNotice('display')).toBe('');
  });

  it('says plainly that hidden is not locked, and that a backup contains the order', () => {
    expect(HIDDEN_NOT_LOCKED).toMatch(/not locked/);
    expect(HIDDEN_NOT_LOCKED).toMatch(/open a backup file/);
    expect(BACKUP_CONTAINS_ORDER).toBe('A backup of a class with an unfinished draw contains the order.');
  });

  it('knows when data holds an order the class has not seen', () => {
    expect(holdsUnrevealedOrder(undefined)).toBe(false);
    expect(holdsUnrevealedOrder(dataWith(newDraft('d0', 'A draft', T0)))).toBe(false);
    const drawn = drawnDraw(2);
    expect(holdsUnrevealedOrder(dataWith(drawn))).toBe(true);
    const [first, second] = drawn.sequence;
    const finished = runActions(drawn, [{ type: 'reveal', entry: first }, { type: 'done', entry: first }, { type: 'reveal', entry: second }]);
    expect(holdsUnrevealedOrder(dataWith(finished))).toBe(false);
    // Someone who will not present is not an unrevealed presenter.
    expect(holdsUnrevealedOrder(dataWith(runActions(drawn, [{ type: 'reveal', entry: first }, { type: 'skip', entry: second, reason: 'other' }])))).toBe(false);
  });
});

describe('capacity line', () => {
  const usage = (fraction: number, level: 'ok' | 'warn' | 'new_work_refused' | 'full', openWorkLimitReached = false) => ({ bytes: Math.round(fraction * 1000), budget: 1000, fraction, level, openWorkLimitReached });

  it('is small below the warning, a banner at 75%, and a refusal at 90% and when full', () => {
    expect(capacityLine(usage(0.129, 'ok'))).toEqual({ tone: 'info', text: 'Presentation history: 12% used.', offerContinue: false });
    expect(capacityLine(usage(0.78, 'warn'))).toMatchObject({ tone: 'notice', offerContinue: true });
    expect(capacityLine(usage(0.78, 'warn')).text).toMatch(/78% full\. You can keep working\..*nothing is deleted/);
    expect(capacityLine(usage(0.913, 'new_work_refused')).text).toMatch(/91% full\. New draws and redraws are not available here/);
    expect(capacityLine(usage(0.995, 'full'))).toMatchObject({ tone: 'stop', offerContinue: true });
    expect(capacityLine(usage(0.995, 'full')).text).toMatch(/is full\. Continue in a new class: every order and record here is kept\./);
  });

  it('says so when no more unfinished work can be added, whatever the percentage', () => {
    const line = capacityLine(usage(0.4, 'ok', true));
    expect(line).toMatchObject({ tone: 'stop', offerContinue: true });
    expect(line.text).toMatch(/as much unfinished presentation work as can be carried/);
  });

  it('never says more than 100%', () => {
    expect(capacityLine(usage(1.2, 'full')).text).not.toMatch(/1[0-9]{2}%/);
  });
});

describe('after a continuation', () => {
  const states: ContinuationState[] = ['not_continued', 'continued', 'missing_unchanged', 'missing_changed', 'blocked'];

  it('offers exactly the ways forward that fit each situation', () => {
    const choices = (state: ContinuationState, canReopen: boolean) => describeContinuation(state, { on: '2026-12-01', newClassName: 'Period 3 (continued)', otherClassName: 'Other', canReopen }).choices;
    expect(choices('not_continued', true)).toEqual([]);
    expect(choices('continued', true)).toEqual(['open_new_class']);
    expect(choices('missing_unchanged', true)).toEqual(['put_it_back', 'create_again', 'reopen_here']);
    expect(choices('missing_unchanged', false)).toEqual(['put_it_back', 'create_again']);
    expect(choices('missing_changed', true)).toEqual(['put_it_back', 'create_from_current', 'reopen_here']);
    expect(choices('missing_changed', false)).toEqual(['put_it_back', 'create_from_current']);
    expect(choices('blocked', true)).toEqual(['reopen_here']);
    expect(choices('blocked', false)).toEqual([]);
  });

  it('never offers to rebuild "exactly as it was" when the class has changed, nor "as it is now" when it has not', () => {
    expect(describeContinuation('missing_changed', { canReopen: true }).choices).not.toContain('create_again');
    expect(describeContinuation('missing_unchanged', { canReopen: true }).choices).not.toContain('create_from_current');
    expect(describeContinuation('blocked', { canReopen: true }).choices.filter((choice) => choice.startsWith('create'))).toEqual([]);
  });

  it('has a message for every situation except "not continued", and says when nothing was overwritten or created', () => {
    for (const state of states) {
      const { message } = describeContinuation(state, { on: '2026-12-01', newClassName: 'New', otherClassName: 'Other', canReopen: true });
      if (state === 'not_continued') expect(message).toBe('');
      else expect(message, state).toMatch(/^[A-Z].*\.$/);
    }
    expect(describeContinuation('continued', { on: '2026-12-01', newClassName: 'Period 3 (continued)' }).message).toBe(
      'Presentations continued in "Period 3 (continued)" on 2026-12-01. The record here is kept and can no longer change.'
    );
    expect(describeContinuation('missing_changed').message).toMatch(/Nothing is created unless you choose it\./);
    expect(describeContinuation('blocked', { otherClassName: 'Other' }).message).toBe('A different class, "Other", is where the continuation was going. Nothing was overwritten.');
  });
});
