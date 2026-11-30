/**
 * Turns a refused or failed presentation write into words.
 *
 * Every service already explains itself in plain language. This adds the two
 * things a screen must always say: that nothing was saved, and what the page
 * did next. No student's name is added here.
 */
import { StoreConflictError, StoreMissingError } from '../../data/local/store';
import { ContinuationChangedError, ContinuationConflictError } from '../../data/local/presentations';
import { PresentationCapacityError } from '../../presentation/capacity';
import { PresentationError } from '../../presentation/types';
import { PresentationInvalidError, PresentationMovedError } from '../../presentation/validate';

export type FailureKind = 'stale' | 'missing' | 'refused' | 'capacity' | 'moved' | 'damaged' | 'continuation' | 'storage';

export interface Failure {
  kind: FailureKind;
  /** The reason, in the service's own words where it has them. */
  reason: string;
}

export const STALE_NOTICE = 'This class changed in another tab or window. Showing the current state.';
export const MISSING_NOTICE = 'This class is no longer in this browser.';

export function describeFailure(err: unknown): Failure {
  if (err instanceof StoreConflictError) return { kind: 'stale', reason: `${STALE_NOTICE} Check it, then press again if you still want to.` };
  if (err instanceof StoreMissingError) return { kind: 'missing', reason: MISSING_NOTICE };
  if (err instanceof PresentationCapacityError) return { kind: 'capacity', reason: err.message };
  if (err instanceof PresentationMovedError) return { kind: 'moved', reason: err.message };
  if (err instanceof PresentationInvalidError) return { kind: 'damaged', reason: err.message };
  if (err instanceof ContinuationConflictError || err instanceof ContinuationChangedError) return { kind: 'continuation', reason: err.message };
  if (err instanceof PresentationError) return { kind: 'refused', reason: err.message };
  const detail = err instanceof Error && err.message ? err.message : 'no reason was given';
  return { kind: 'storage', reason: `The browser could not save it (${detail}).` };
}

/** The whole line a teacher sees after a press that was not stored. */
export function notSavedLine(failure: Failure): string {
  // Each capacity and continuation message already says that nothing was changed, or what was not created.
  return `NOT SAVED. Nothing was changed. ${failure.reason}`;
}
