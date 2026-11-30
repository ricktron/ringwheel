import { useEffect, useRef, useState } from 'react';
import { performAction } from '../../data/local/presentations';
import type { DrawAction } from '../../presentation/actions';
import { SKIP_REASON_LABEL } from '../../presentation/describe';
import { SKIP_REASONS, type SkipReason } from '../../presentation/types';
import { ConfirmDialog } from './ConfirmDialog';
import type { DrawViewProps } from './props';
import { Peek } from './Peek';
import { SHORTCUTS, shortcutFor, type ShortcutAction } from './shortcuts';
import { displayAddress } from './sync';
import { listRows, longDate, nextMeetingDate, runView } from './view';

type DeferHow = 'after_next' | 'next_meeting' | 'end';
/** `seen` is the state of the class when the question was put, so an answer is never applied to a later state. */
type Asking = { kind: 'defer'; entry: number; name: string; presenting: boolean; seen: string } | { kind: 'skip'; entry: number; name: string; seen: string } | null;

/**
 * The in-class view. The one teacher view that may be mirrored, and only while
 * Peek is not held; the student display is the projector view.
 *
 * As it opens it shows only names the class has already been shown: who is
 * presenting, counts, and reasons. The alphabetical list of students is closed
 * until the teacher opens it, and says nothing about the order.
 */
export function RunConsole({ desk, draw, locked }: DrawViewProps) {
  const { workspace, press, busy, today } = desk;
  const [listOpen, setListOpen] = useState(false);
  const [question, setAsking] = useState<Asking>(null);
  // A question names a presenter by their place in the draw as it was on screen. If the class has
  // been re-read since (another tab acted, or redrew the order), the question is dropped, not answered.
  const seen = `${workspace.presentation?.epoch ?? ''}:${workspace.presentation?.rev ?? 0}`;
  const asking = question && question.seen === seen ? question : null;
  const [deferHow, setDeferHow] = useState<DeferHow>('after_next');
  const [skipReason, setSkipReason] = useState<SkipReason>('will_not_present');
  // Off whenever this view is opened, and never remembered (owner decision, 2026-11-30).
  const [keys, setKeys] = useState(false);

  const ctx = { roster: workspace.students, inactive: workspace.presentation?.inactive ?? [], today };
  const view = runView(draw, workspace.students, ctx);
  const archived = draw.status === 'archived';
  const disabled = locked || busy;
  const stopped = disabled || archived;

  const act = (action: DrawAction, saved?: string) => press(({ store, classId, token, now, today: day }) => performAction(store, classId, token, draw.id, action, { now, today: day }), saved);

  // What each shortcut does right now. Read at the moment of the key press, so a key always acts on the view on screen.
  const shortcuts = useRef<Record<ShortcutAction, () => void>>({ reveal: () => undefined, done: () => undefined, on_deck: () => undefined, undo: () => undefined });
  shortcuts.current = {
    reveal: () => !stopped && view.presentingEntry === null && view.nextEntry !== null && void act({ type: 'reveal', entry: view.nextEntry }),
    done: () => !stopped && view.presentingEntry !== null && void act({ type: 'done', entry: view.presentingEntry }),
    on_deck: () => !stopped && view.deckEntry !== null && void act({ type: 'on_deck', entry: view.deckEntry }),
    undo: () => !disabled && view.undo !== null && void act({ type: 'undo', event: view.undo.event }, 'Saved. The action was undone. It stays in the record.'),
  };
  useEffect(() => {
    if (!keys) return;
    const onKey = (event: KeyboardEvent) => {
      const action = shortcutFor(event, document);
      if (!action) return;
      event.preventDefault();
      shortcuts.current[action]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keys]);

  const confirm = async () => {
    const question = asking;
    if (!question) return;
    if (question.kind === 'defer') await act({ type: 'defer', entry: question.entry, how: deferHow });
    else await act({ type: 'skip', entry: question.entry, reason: skipReason }, 'Saved. This can be reversed with Restore in the list of students.');
    setAsking(null);
  };

  const askDefer = (entry: number, name: string, presenting: boolean) => {
    setDeferHow(presenting ? 'after_next' : 'next_meeting');
    setAsking({ kind: 'defer', entry, name, presenting, seen });
  };
  const askSkip = (entry: number, name: string) => {
    setSkipReason('will_not_present');
    setAsking({ kind: 'skip', entry, name, seen });
  };

  const holdDate = nextMeetingDate(draw, today);
  const deferChoices: { how: DeferHow; label: string; detail: string }[] = [
    { how: 'after_next', label: 'After the next presenter', detail: 'They go back into the order, right after the next available presenter.' },
    { how: 'next_meeting', label: 'Next meeting', detail: `They keep their place and are held until ${longDate(holdDate)}.` },
    { how: 'end', label: 'End of the order', detail: 'They move to the last place in the order.' },
  ];

  return (
    <div className="space-y-5" data-testid="run-view" data-state={view.state}>
      <section className="panel text-center" aria-labelledby="now-heading">
        <p className="text-ink-dim" data-testid="run-title">
          {view.title}
        </p>
        <h3 id="now-heading" className="eyebrow mt-2">
          {view.presentingName ? 'Presenting now' : 'Now'}
        </h3>
        {view.presentingName ? (
          <p className="mt-1 break-words text-5xl font-extrabold text-sun md:text-7xl" data-testid="presenting-name">
            {view.presentingName}
          </p>
        ) : (
          <p className="mt-1 text-3xl font-bold md:text-4xl" data-testid="nobody-presenting">
            {view.state === 'finished' ? 'All presentations are complete.' : view.state === 'archived' ? 'This draw is archived.' : 'Nobody is presenting.'}
          </p>
        )}
        {view.onDeckName && (
          <p className="mt-2 text-xl" data-testid="on-deck-name">
            On deck: <span className="font-bold">{view.onDeckName}</span>
          </p>
        )}
        <p className="mt-3 text-xl" data-testid="run-progress">
          {view.progressLine}
        </p>
        <p className="mt-1 text-lg text-ink-dim" data-testid="next-line">
          {view.nextLine}
        </p>
      </section>

      <section aria-label="Actions" className="flex flex-wrap items-start gap-3">
        <button
          type="button"
          className="btn btn-primary px-6 py-3 text-xl"
          disabled={stopped || view.presentingEntry !== null || view.nextEntry === null}
          onClick={() => view.nextEntry !== null && act({ type: 'reveal', entry: view.nextEntry })}
          data-testid="reveal"
        >
          Reveal next presenter
        </button>
        <button
          type="button"
          className="btn btn-leaf px-6 py-3 text-xl"
          disabled={stopped || view.presentingEntry === null}
          onClick={() => view.presentingEntry !== null && act({ type: 'done', entry: view.presentingEntry })}
          data-testid="done"
        >
          Done
        </button>
        <button
          type="button"
          className="btn px-4 py-3 text-lg"
          disabled={stopped || view.presentingEntry === null}
          onClick={() => view.presentingEntry !== null && askDefer(view.presentingEntry, view.presentingName ?? '', true)}
          data-testid="defer"
        >
          Defer…
        </button>
        <button
          type="button"
          className="btn px-4 py-3 text-lg"
          disabled={stopped || view.presentingEntry === null}
          onClick={() => view.presentingEntry !== null && askSkip(view.presentingEntry, view.presentingName ?? '')}
          data-testid="skip"
        >
          Skip…
        </button>
        <button
          type="button"
          className="btn px-4 py-3 text-lg"
          disabled={stopped || view.deckEntry === null}
          onClick={() => view.deckEntry !== null && act({ type: 'on_deck', entry: view.deckEntry })}
          data-testid="on-deck"
        >
          Show next on deck
        </button>
        <button type="button" className="btn px-4 py-3 text-lg" aria-expanded={listOpen} aria-controls="student-list" onClick={() => setListOpen(!listOpen)} data-testid="toggle-list">
          {listOpen ? 'Close the list of students' : 'Absent today, and other students…'}
        </button>
        <span className="flex flex-col">
          <button
            type="button"
            className="btn px-4 py-3 text-lg"
            disabled={disabled || view.undo === null}
            onClick={() => view.undo && act({ type: 'undo', event: view.undo.event }, 'Saved. The action was undone. It stays in the record.')}
            data-testid="undo"
          >
            {view.undo ? view.undo.label : 'Undo'}
          </button>
          {view.undo?.caution && (
            <span className="mt-1 text-sm text-sun" data-testid="undo-caution">
              {view.undo.caution}
            </span>
          )}
        </span>
        <Peek draw={draw} roster={workspace.students} ctx={ctx} disabled={stopped} />
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3" aria-label="Display and keyboard">
        <a className="btn" href={displayAddress(workspace.id, draw.id)} target="ringwheel-display" rel="noopener" data-testid="open-display">
          Open the student display
        </a>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={keys} onChange={(event) => setKeys(event.target.checked)} data-testid="shortcuts-switch" />
          <span>Keyboard shortcuts (off each time this page opens)</span>
        </label>
        {keys && (
          <p className="w-full text-sm" data-testid="shortcuts-help">
            {SHORTCUTS.map((shortcut) => `${shortcut.key}: ${shortcut.label}`).join('. ')}. Keys do nothing while you are typing or a question is open.
          </p>
        )}
      </section>
      {view.presentingEntry !== null && !stopped && (
        <p className="text-sm text-ink-dim">Mark the current presenter Done, or defer or skip them, before revealing the next.</p>
      )}
      {archived && (
        <div className="rounded-xl border border-line p-4">
          <p>This draw is archived. Nothing in it can change until it is restored from the archive.</p>
          <button type="button" className="btn mt-2" disabled={disabled} onClick={() => act({ type: 'unarchive' }, 'Saved. The draw was restored from the archive.')} data-testid="unarchive">
            Restore from archive
          </button>
        </div>
      )}

      {listOpen && (
        <section id="student-list" className="panel" aria-labelledby="list-heading" data-testid="student-list">
          <h3 id="list-heading" className="text-xl font-bold">
            Students in this draw
          </h3>
          <p className="mt-1 text-sm text-ink-dim">In alphabetical order. This list says nothing about the order that was drawn.</p>
          <ul className="mt-3 divide-y divide-line">
            {listRows(draw, workspace.students, today).map((row) => (
              <li key={row.entry} className="flex flex-wrap items-center justify-between gap-2 py-2" data-entry={row.entry} data-status={row.status}>
                <span>
                  <span className="font-semibold">{row.name}</span>
                  <span className="block text-sm text-ink-dim" data-testid="list-status">
                    {row.statusText}
                    {row.onRoster ? '' : '. No longer on the roster'}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  {(row.open || row.absentToday) && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={row.absentToday}
                        disabled={stopped}
                        onChange={() =>
                          row.absentToday
                            ? act({ type: 'present', entry: row.entry })
                            : act(
                                { type: 'absent', entry: row.entry },
                                row.status === 'presenting' ? 'Saved. They are back in the order at their place. Their name has already been seen.' : undefined
                              )
                        }
                        aria-label={`${row.name} is absent today`}
                      />
                      Absent today
                    </label>
                  )}
                  {row.open && (
                    <>
                      <button type="button" className="btn" disabled={stopped} onClick={() => askDefer(row.entry, row.name, row.status === 'presenting')} aria-label={`Defer ${row.name}`}>
                        Defer…
                      </button>
                      <button type="button" className="btn" disabled={stopped} onClick={() => askSkip(row.entry, row.name)} aria-label={`Skip ${row.name}`}>
                        Skip…
                      </button>
                    </>
                  )}
                  {row.status === 'skipped' && (
                    <button type="button" className="btn" disabled={stopped} onClick={() => act({ type: 'restore', entry: row.entry })} aria-label={`Restore ${row.name}`}>
                      Restore
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {asking?.kind === 'defer' && (
        <ConfirmDialog title={`Defer ${asking.name}?`} confirmLabel="Defer" busy={busy} confirmDisabled={locked} onConfirm={confirm} onCancel={() => setAsking(null)} testId="defer-dialog">
          <fieldset className="space-y-2">
            <legend className="eyebrow">When should they present?</legend>
            {deferChoices.map((choice) => (
              <label key={choice.how} className="flex items-start gap-3 rounded-lg border border-line p-3">
                <input type="radio" name="defer-how" className="mt-1" checked={deferHow === choice.how} onChange={() => setDeferHow(choice.how)} value={choice.how} />
                <span>
                  <span className="font-bold">{choice.label}</span>
                  <span className="block text-sm text-ink-dim">{choice.detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {asking.presenting && <p className="text-sm text-ink-dim">Their name has already been seen. Deferring does not hide it.</p>}
        </ConfirmDialog>
      )}
      {asking?.kind === 'skip' && (
        <ConfirmDialog title={`Skip ${asking.name}?`} confirmLabel="Skip" busy={busy} confirmDisabled={locked} onConfirm={confirm} onCancel={() => setAsking(null)} testId="skip-dialog">
          <p>They will not present in this draw. This can be reversed: open the list of students and press Restore.</p>
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Reason</span>
            <select className="field" value={skipReason} onChange={(e) => setSkipReason(e.target.value as SkipReason)}>
              {SKIP_REASONS.map((key) => (
                <option key={key} value={key}>
                  {SKIP_REASON_LABEL[key]}
                </option>
              ))}
            </select>
          </label>
        </ConfirmDialog>
      )}
    </div>
  );
}
