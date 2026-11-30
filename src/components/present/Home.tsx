import { useState, type FormEvent } from 'react';
import { useData } from '../../data/context';
import { createDraw, discardDraft, performAction } from '../../data/local/presentations';
import { DRAW_STATUS_LABEL, HIDDEN_NOT_LOCKED } from '../../presentation/describe';
import { PRESENTATION_LIMITS, type PresentationDraw } from '../../presentation/types';
import { ConfirmDialog } from './ConfirmDialog';
import type { ViewProps } from './props';
import { longDate, plural, titleOf } from './view';

interface HomeProps extends ViewProps {
  /** Draws whose stored record does not check out, with the reason. */
  damaged: Map<string, string>;
}

const progressOf = (draw: PresentationDraw): string => {
  if (draw.status === 'draft') return `Not drawn yet. ${plural(draw.meetings.length, 'meeting date')} entered.`;
  const done = draw.entries.filter((entry) => entry.status === 'done').length;
  const total = draw.entries.filter((entry) => entry.status !== 'skipped').length;
  return `${done} of ${total} done.`;
};

/** The class's draws, in words: what state each is in and how far along. No student is named. */
export function Home({ desk, locked, go, damaged }: HomeProps) {
  const { workspaces } = useData();
  const { workspace, press, busy } = desk;
  const [title, setTitle] = useState('');
  const [discarding, setDiscarding] = useState<PresentationDraw | null>(null);
  const data = workspace.presentation;
  const draws = Array.isArray(data?.draws) ? data.draws : [];
  const disabled = locked || busy;

  const from = data?.continuedFrom ? workspaces.find((candidate) => candidate.id === data.continuedFrom?.classId) : undefined;
  const fromOn = from?.presentation?.movedTo?.classId === workspace.id ? from.presentation.movedTo.on : null;

  const create = async (event: FormEvent) => {
    event.preventDefault();
    let created = '';
    const ok = await press(async ({ store, classId, token, now }) => {
      const result = await createDraw(store, classId, token, title, { now });
      created = result.drawId;
      return result.workspace;
    });
    if (ok) {
      setTitle('');
      go({ draw: created, view: 'setup' });
    }
  };

  return (
    <div className="space-y-5" data-testid="home-view">
      {data?.continuedFrom && (
        <p className="rounded-xl border border-line p-4" data-testid="continued-from">
          {from ? `Continued from "${from.name}"${fromOn ? ` on ${longDate(fromOn)}` : ''}. That class keeps the full record.` : 'Continued from a class that is no longer in this browser.'}
        </p>
      )}

      <section className="panel" aria-labelledby="draws-heading">
        <h2 id="draws-heading" className="text-2xl font-bold">
          Presentation draws
        </h2>
        <p className="mt-1 text-sm text-ink-dim" data-testid="hidden-not-locked">
          {HIDDEN_NOT_LOCKED}
        </p>
        {draws.length === 0 ? (
          <p className="mt-3" data-testid="no-draws">
            This class has no presentation draws yet.
          </p>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="draw-list">
            {draws.map((draw) => {
              const damage = damaged.get(draw.id);
              return (
                <li key={draw.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3" data-draw={draw.id} data-status={draw.status}>
                  <span>
                    <span className="text-lg font-bold">{titleOf(draw)}</span>
                    <span className="block text-sm" data-testid="draw-status">
                      {damage === undefined ? (
                        <>
                          <span className="font-semibold">{DRAW_STATUS_LABEL[draw.status]}.</span> {progressOf(draw)}
                        </>
                      ) : (
                        "This draw's stored record does not check out."
                      )}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => go({ draw: draw.id, view: damage !== undefined ? 'record' : draw.status === 'draft' ? 'setup' : 'run' })}
                      aria-label={`Open ${titleOf(draw)}`}
                      data-testid="open-draw"
                    >
                      Open
                    </button>
                    {damage === undefined && draw.status === 'draft' && (
                      <button type="button" className="btn" disabled={disabled} onClick={() => setDiscarding(draw)} aria-label={`Discard the draft ${draw.title}`}>
                        Discard…
                      </button>
                    )}
                    {damage === undefined && draw.status !== 'draft' && draw.status !== 'archived' && (
                      <button
                        type="button"
                        className="btn"
                        disabled={disabled}
                        onClick={() =>
                          press(
                            ({ store, classId, token, now, today }) => performAction(store, classId, token, draw.id, { type: 'archive' }, { now, today }),
                            'Saved. The draw is archived. It can be restored from the archive at any time.'
                          )
                        }
                        aria-label={`Archive ${draw.title}`}
                      >
                        Archive
                      </button>
                    )}
                    {damage === undefined && draw.status === 'archived' && (
                      <button
                        type="button"
                        className="btn"
                        disabled={disabled}
                        onClick={() =>
                          press(({ store, classId, token, now, today }) => performAction(store, classId, token, draw.id, { type: 'unarchive' }, { now, today }), 'Saved. The draw was restored from the archive.')
                        }
                        aria-label={`Restore ${draw.title} from the archive`}
                      >
                        Restore from archive
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        <form onSubmit={create} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="eyebrow">Title of a new draw (students will see it)</span>
            <input className="field" value={title} maxLength={PRESENTATION_LIMITS.titleLength} onChange={(e) => setTitle(e.target.value)} disabled={disabled} data-testid="new-draw-title" />
          </label>
          <button type="submit" className="btn btn-primary" disabled={disabled || title.trim() === ''} data-testid="new-draw">
            New presentation draw
          </button>
        </form>
        <button type="button" className="btn mt-4" onClick={() => go({ draw: null, view: 'students' })} data-testid="open-students">
          Who is presenting in this class…
        </button>
      </section>

      {discarding && (
        <ConfirmDialog
          title="Discard this draft?"
          confirmLabel="Discard the draft"
          danger
          busy={busy} confirmDisabled={locked}
          onConfirm={async () => {
            const { id } = discarding;
            await press(({ store, classId, token }) => discardDraft(store, classId, token, id), 'Saved. The draft was discarded.');
            setDiscarding(null);
          }}
          onCancel={() => setDiscarding(null)}
          testId="discard-dialog"
        >
          <p>The draft "{discarding.title}" has no drawn order. Its title, timing, dates and exclusions will be removed. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
