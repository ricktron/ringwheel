import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../../data/context';
import { continuationStatus, continueInNewClass, finishMoving, reopenPresentations, usageOf, type ContinuationStatus } from '../../data/local/presentations';
import {
  CONTINUATION_CHOICE_LABEL,
  REOPEN_NOT_AVAILABLE,
  capacityLine,
  continueSteps,
  describeContinuation,
  type ContinuationChoice,
} from '../../presentation/describe';
import { ConfirmDialog } from './ConfirmDialog';
import type { PresentationConsole } from './useConsole';
import { longDate } from './view';

interface ContinuationProps {
  desk: PresentationConsole;
  /** True when the stored record does not check out. Nothing can be continued from a record like that. */
  damaged: boolean;
  /** Called after "Continue in a new class" succeeded, with the new class's id. */
  onContinued(destinationId: string): void;
  /** Open another class that is in this browser. */
  onOpenClass(id: string): void;
}

type Asking = 'continue' | 'create_again' | 'create_from_current' | 'reopen_here' | null;

/**
 * How full the class's presentation history is, "Continue in a new class",
 * and what to do when the class it continued in is missing.
 *
 * Every button here calls one service, and each service is one storage step.
 * Nothing on this panel creates a class in one step and fixes it in another.
 */
export function Continuation({ desk, damaged, onContinued, onOpenClass }: ContinuationProps) {
  const { store, workspaces } = useData();
  const { workspace, press, busy, loading, missing, reads } = desk;
  // While the class is unread, the page does not know what storage holds, so nothing here may be pressed.
  // A dialog that is already open keeps its Cancel button, and loses its Confirm.
  const blocked = desk.unread !== null || damaged;
  const [asking, setAsking] = useState<Asking>(null);
  /** What storage said, and which continuation it said it about. An answer about an earlier one is never shown. */
  const [answer, setAnswer] = useState<{ about: string; status: ContinuationStatus } | null>(null);
  const [recoveryCopy, setRecoveryCopy] = useState(false);
  const [statusProblem, setStatusProblem] = useState<string | null>(null);

  const data = workspace.presentation;
  const moved = data?.movedTo ?? null;
  const movedKey = moved ? `${moved.classId}|${moved.at}` : '';
  const classRev = workspace.rev;
  const classId = workspace.id;

  // Where the continuation stands. Reads only: looking never creates or changes anything.
  useEffect(() => {
    let cancelled = false;
    if (movedKey === '' || loading || missing || damaged) return;
    (async () => {
      const next = await continuationStatus(store, classId);
      let copy = false;
      if (next.state === 'missing_unchanged' || next.state === 'missing_changed') {
        const points = await store.listRecoveryPoints();
        copy = points.some((point) => point.bundles.some((bundle) => bundle.workspace.id === next.destinationId));
      }
      if (cancelled) return;
      setAnswer({ about: movedKey, status: next });
      setRecoveryCopy(copy);
      setStatusProblem(null);
    })().catch((err: unknown) => {
      if (!cancelled) setStatusProblem(err instanceof Error ? err.message : 'The other class could not be read.');
    });
    return () => {
      cancelled = true;
    };
    // `workspaces` is the class list: it changes when this tab creates, deletes or puts back a class.
    // `reads` goes up whenever this page reads or writes the class, which includes coming back to
    // the tab: another tab may have deleted or restored the other class in the meantime.
  }, [store, classId, movedKey, classRev, workspaces, loading, missing, damaged, reads]);

  // A record that does not check out cannot be measured or continued. The page says so above.
  // Nothing in such a record can be relied on, the "continued" marker included.
  if (loading || missing || !data || damaged) return null;

  const usage = usageOf(workspace);
  const line = capacityLine(usage);
  const lineTone = line.tone === 'stop' ? 'border-2 border-bad bg-bad/10' : line.tone === 'notice' ? 'border-2 border-sun bg-sun/10' : '';

  const run = async () => {
    const what = asking;
    if (what === 'continue') {
      let destination = '';
      const ok = await press(async ({ store: s, classId: id, token, now, today }) => {
        destination = (await continueInNewClass(s, id, token, { now, today })).destinationId;
      }, 'Saved. Presentations continue in the new class.');
      setAsking(null);
      if (ok && destination) onContinued(destination);
      return;
    }
    if (what === 'create_again' || what === 'create_from_current') {
      // The service reports whether it created the class or found it already there. The page says which.
      let created = false;
      await press(
        async ({ store: s, classId: id, now }) => {
          created = (await finishMoving(s, id, { now, acceptCurrentClass: what === 'create_from_current' })).created;
        },
        () => (created ? 'Saved. The class these presentations continue in was created.' : 'Nothing needed to be created: the class these presentations continue in is already in this browser. Nothing was changed.')
      );
    } else if (what === 'reopen_here') {
      await press(({ store: s, classId: id, token, now }) => reopenPresentations(s, id, token, now), 'Saved. Presentations are reopened in this class.');
    }
    setAsking(null);
  };

  const status = answer && answer.about === movedKey ? answer.status : null;
  const current = moved && status && status.state !== 'not_continued' ? status : null;
  const wording = current
    ? describeContinuation(current.state, {
        on: longDate(current.on),
        newClassName: current.state === 'continued' ? current.destination.name : undefined,
        otherClassName: current.state === 'blocked' ? current.other.name : undefined,
        canReopen: current.state === 'continued' ? false : current.canReopen,
      })
    : null;
  const when = current ? longDate(current.on) : '';

  const choiceButton = (choice: ContinuationChoice) => {
    const label = CONTINUATION_CHOICE_LABEL[choice];
    if (choice === 'open_new_class') {
      return (
        <button key={choice} type="button" className="btn btn-primary" onClick={() => current?.state === 'continued' && onOpenClass(current.destination.id)} data-testid="choice-open_new_class">
          {label}
        </button>
      );
    }
    if (choice === 'put_it_back') {
      return recoveryCopy ? (
        <Link key={choice} to="/classes" className="btn" data-testid="choice-put_it_back">
          {label} (on the Classes page)
        </Link>
      ) : (
        <span key={choice} className="text-sm text-ink-dim" data-testid="no-recovery-copy">
          No recovery copy of that class is in this browser, so it cannot be put back from Recovery. A backup file that holds it can still be restored on the Classes page.
        </span>
      );
    }
    return (
      <button key={choice} type="button" className="btn" disabled={busy || blocked} onClick={() => setAsking(choice)} data-testid={`choice-${choice}`}>
        {label}…
      </button>
    );
  };

  return (
    <div className="space-y-3" data-testid="capacity-area">
      {!moved && (
        <div className={`rounded-xl p-3 ${lineTone} ${line.tone === 'info' ? 'text-sm text-ink-dim' : ''}`} data-testid="capacity-line" data-level={usage.level} data-tone={line.tone} role={line.tone === 'info' ? undefined : 'status'}>
          <p className={line.tone === 'info' ? '' : 'font-semibold'}>{line.text}</p>
          {line.offerContinue && (
            <button type="button" className="btn mt-2" disabled={busy || blocked} onClick={() => setAsking('continue')} data-testid="continue-in-new-class">
              Continue in a new class…
            </button>
          )}
        </div>
      )}

      {moved && (
        <section className="rounded-xl border-2 border-sun bg-sun/10 p-4" aria-labelledby="continued-heading" data-testid="continuation-panel" data-state={current?.state ?? 'checking'}>
          <h2 id="continued-heading" className="text-xl font-bold">
            Presentations in this class are read-only
          </h2>
          {!current || !wording ? (
            <p className="mt-2" role="status">
              {statusProblem ? `Could not check the class these presentations continued in. ${statusProblem}` : 'Checking the class these presentations continued in…'}
            </p>
          ) : (
            <>
              <p className="mt-2" data-testid="continuation-message">
                {wording.message}
              </p>
              <p className="mt-1 text-sm text-ink-dim">The wheel, the roster and the spins in this class keep working.</p>
              {current.state !== 'continued' && !current.canReopen && (
                <p className="mt-2 font-semibold" data-testid="reopen-not-available">
                  {REOPEN_NOT_AVAILABLE}
                </p>
              )}
              {current.state === 'blocked' && (
                <p className="mt-2 text-sm">
                  To create the continuation again, that other class would first have to be removed on the Classes page. A recovery copy of it is kept there.
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="continuation-choices">
                {wording.choices.map(choiceButton)}
              </div>
            </>
          )}
        </section>
      )}

      {asking === 'continue' && (
        <ConfirmDialog title="Continue in a new class?" confirmLabel="Continue in a new class" busy={busy} confirmDisabled={blocked} onConfirm={run} onCancel={() => setAsking(null)} testId="continue-dialog">
          <ul className="list-disc space-y-1 pl-6" data-testid="continue-steps">
            {continueSteps(workspace.name).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
          <p className="text-sm text-ink-dim">It is done in one step. If it cannot be done, nothing is changed.</p>
        </ConfirmDialog>
      )}
      {asking === 'create_again' && (
        <ConfirmDialog title="Create the class again?" confirmLabel="Create it again" busy={busy} confirmDisabled={blocked} onConfirm={run} onCancel={() => setAsking(null)} testId="create-again-dialog">
          <p>
            The class these presentations continued in is rebuilt exactly as it was first created on {when}: the same students, settings, ring weights and presentation state. Nothing in this class changes.
          </p>
          <p className="text-sm text-ink-dim">Anything done in that class after it was created is not brought back by this. Only a recovery copy or a backup holds that.</p>
        </ConfirmDialog>
      )}
      {asking === 'create_from_current' && (
        <ConfirmDialog title="Create it from this class as it is now?" confirmLabel="Create it from this class as it is now" busy={busy} confirmDisabled={blocked} onConfirm={run} onCancel={() => setAsking(null)} testId="create-from-current-dialog">
          <p>
            The new class will get this class's roster, settings and ring weights as they are today, not as they were on {when}. Its presentation state is the state recorded on {when}.
          </p>
          <p>Nothing in this class changes. If you would rather have the class exactly as it was, put it back from Recovery or restore a backup instead.</p>
        </ConfirmDialog>
      )}
      {asking === 'reopen_here' && (
        <ConfirmDialog title="Reopen presentations here?" confirmLabel="Reopen presentations here" busy={busy} confirmDisabled={blocked} onConfirm={run} onCancel={() => setAsking(null)} testId="reopen-dialog">
          <p>Work will continue here instead of in a new class. The record of the continuation is kept.</p>
          <p className="text-sm text-ink-dim">This is refused, with nothing changed, if the other class exists after all, or if this class is too full to be reopened.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
