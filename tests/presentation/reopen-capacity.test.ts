/**
 * Reopening and the reserve.
 *
 * The reserve exists so the "continued in another class" marker always fits.
 * Nothing else may use it. A reopening removes the marker's summary, so it is
 * smaller than the record it replaces, and it once slipped past the growth
 * rule: a full class could be reopened into the reserve, and every round of
 * "continue, lose the new class, reopen" used a little more of it.
 */
import { describe, expect, it } from 'vitest';
import { buildContinuation } from '../../src/presentation/carry-over';
import { PresentationCapacityError, checkCapacity, presentationFileBytes, type CapacityLimits } from '../../src/presentation/capacity';
import { markMoved, markReopened } from '../../src/presentation/eligibility';
import { PRESENTATION_LIMITS, type PresentationData } from '../../src/presentation/types';
import { commitPresentation, validatePresentation } from '../../src/presentation/validate';
import { createRng } from '../../src/utils/spin-engine';
import { act } from '../../src/presentation/actions';
import { dataWith, drawnDraw } from './faults';
import { DAY, T0, pickAction, rosterOf, ticker } from './random-actions';

const small: CapacityLimits = { budgetBytes: 60000, reserveBytes: 2000, warnFraction: 0.75, newWorkFraction: 0.9, carryBytes: 30000 };
const commit = (before: PresentationData | undefined, proposed: PresentationData, limits: CapacityLimits = small) =>
  commitPresentation(before, proposed, T0, () => 'e1', limits);
const refusal = (run: () => unknown): PresentationCapacityError | null => {
  try {
    run();
    return null;
  } catch (err) {
    expect(err).toBeInstanceOf(PresentationCapacityError);
    return err as PresentationCapacityError;
  }
};

describe('reopening a class that was continued elsewhere', () => {
  const continued = commit(undefined, dataWith(drawnDraw(4)));
  const moved = commit(continued, markMoved(continued, 'class-b', T0, DAY, 2));
  const reopened = markReopened(moved, T0);
  const after = presentationFileBytes(commit(moved, reopened, PRESENTATION_LIMITS));
  /** Limits whose ordinary limit (budget minus reserve) is exactly `ordinary` bytes. */
  const withOrdinary = (ordinary: number): CapacityLimits => ({ ...small, budgetBytes: ordinary + 2000, reserveBytes: 2000, carryBytes: 1024 * 1024 });

  it('is allowed when the reopened class is exactly at its ordinary limit, and refused one byte above it', () => {
    expect(refusal(() => checkCapacity(moved, commit(moved, reopened, PRESENTATION_LIMITS), withOrdinary(after)))).toBeNull();
    const err = refusal(() => checkCapacity(moved, commit(moved, reopened, PRESENTATION_LIMITS), withOrdinary(after - 1)));
    expect(err?.kind).toBe('cannot_reopen');
  });

  it('is refused by the write gate itself, so no caller can store it', () => {
    expect(() => commit(moved, reopened, withOrdinary(after - 1))).toThrow(PresentationCapacityError);
    expect(commit(moved, reopened, withOrdinary(after)).movedTo).toBeNull();
  });

  it('really is smaller than the continued record, which is why the growth rule alone did not catch it', () => {
    expect(after).toBeLessThan(presentationFileBytes(moved));
  });

  it('says what happened and what to do instead, and does not tell the teacher to continue a class that already was', () => {
    const { message } = new PresentationCapacityError('cannot_reopen');
    expect(message).toBe(
      "This class's presentation history is too full to be reopened here. Nothing was changed. Its presentations continue in the other class: put that class back from Recovery, or create it again."
    );
    expect(message).not.toMatch(/Continue in a new class/);
  });

  it('does not touch any other shrinking write: a class above its ordinary limit that was never continued may still get smaller', () => {
    // Not a state the app produces. The rule is about leaving the continued state, and nothing else.
    const limits = withOrdinary(presentationFileBytes(continued) - 10);
    const smaller = { ...continued, updatedAt: '' };
    expect(presentationFileBytes(smaller)).toBeLessThan(presentationFileBytes(continued));
    expect(refusal(() => checkCapacity(continued, smaller, limits))).toBeNull();
  });
});

describe('the reserve is never used up', () => {
  it(
    'over 4,000 random steps that mix classroom actions with "continue, lose the new class, reopen": whatever is stored a restore accepts, a class that is not continued is within its ordinary limit, and the marker is never refused',
    () => {
      const rng = createRng('reserve');
      const tick = ticker();
      const ordinary = small.budgetBytes - small.reserveBytes;
      let data = commit(undefined, dataWith(drawnDraw(8, 'd1', 'One'), drawnDraw(6, 'd2', 'Two')));
      let classes = 1;
      const seen = { moved: 0, reopened: 0, reopenRefused: 0, actionRefused: 0, carriedOn: 0 };

      const checkStored = (step: number) => {
        const bytes = presentationFileBytes(data);
        expect(validatePresentation(data, small), `step ${step}: the stored record would be refused on restore`).toMatchObject({ ok: true });
        expect(bytes, `step ${step}: over budget`).toBeLessThanOrEqual(small.budgetBytes);
        if (!data.movedTo) expect(bytes, `step ${step}: a class that is not continued is in the reserve`).toBeLessThanOrEqual(ordinary);
      };
      /** The marker must fit, every time, from any state the gate has stored. */
      const moveOn = (step: number, at: string) => {
        const err = refusal(() => {
          data = commit(data, markMoved(data, `class-${classes + 1}`, at, DAY, 2));
        });
        expect(err, `step ${step}: "continue in a new class" was refused (${err?.kind})`).toBeNull();
        seen.moved += 1;
      };

      for (let step = 0; step < 4000; step++) {
        const at = tick();
        if (data.movedTo) {
          // The new class has been lost. Try to reopen.
          const before = JSON.stringify(data);
          const err = refusal(() => {
            data = commit(data, markReopened(data, at));
          });
          if (!err) seen.reopened += 1;
          else {
            expect(err.kind, `step ${step}`).toBe('cannot_reopen');
            expect(JSON.stringify(data), `step ${step}: a refused reopen changed the record`).toBe(before);
            seen.reopenRefused += 1;
            // The way forward that must remain: build the continuation again and carry on there.
            const continuation = buildContinuation(data, { sourceClassId: `class-${classes}`, n: data.classLog.length, at, on: DAY });
            expect(validatePresentation({ ...continuation, rev: 1 }, small), `step ${step}: the continuation was not valid`).toMatchObject({ ok: true });
            data = commitPresentation(undefined, continuation, at, () => `e${classes + 1}`, small);
            classes += 1;
            seen.carriedOn += 1;
            if (data.draws.every((d) => !d.order)) data = commit(data, { ...data, draws: [...data.draws, drawnDraw(6, `n${classes}`, 'New')] });
          }
        } else if (rng() < 0.2) {
          moveOn(step, at);
        } else {
          const open = data.draws.filter((d) => d.order !== null);
          const draw = open[Math.floor(rng() * open.length)];
          const context = { roster: rosterOf(8), inactive: data.inactive, today: DAY, at };
          const action = pickAction(draw, context, rng);
          const err = action
            ? refusal(() => {
                data = commit(data, { ...data, draws: data.draws.map((d) => (d.id === draw.id ? act(d, action, context) : d)) });
              })
            : null;
          if (err || !action) {
            seen.actionRefused += 1;
            moveOn(step, at);
          }
        }
        checkStored(step);
      }
      // The run really did exercise every branch, many times.
      expect(seen.moved).toBeGreaterThan(200);
      expect(seen.reopened).toBeGreaterThan(100);
      expect(seen.reopenRefused).toBeGreaterThan(5);
      expect(seen.carriedOn).toBe(seen.reopenRefused);
    },
    60000
  );
});
