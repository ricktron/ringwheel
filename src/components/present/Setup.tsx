import { useState, type FormEvent } from 'react';
import { changeDraft, discardDraft, drawTheOrder, renameDraw } from '../../data/local/presentations';
import { EXCLUSION_REASON_LABEL, HIDDEN_NOT_LOCKED, INACTIVE_REASON_LABEL } from '../../presentation/describe';
import type { DraftPatch } from '../../presentation/draw';
import { eligibleForDraw } from '../../presentation/eligibility';
import { slotsFor } from '../../presentation/schedule';
import { EXCLUSION_REASONS, PRESENTATION_LIMITS, isDateKey, type ExclusionReason } from '../../presentation/types';
import { ConfirmDialog } from './ConfirmDialog';
import type { DrawViewProps, ScheduleChange } from './props';
import { ScheduleEditor } from './ScheduleEditor';
import { longDate, plural, rosterLabels } from './view';

type Asking = { kind: 'draw' } | { kind: 'redraw' } | { kind: 'discard' } | { kind: 'exclude'; studentId: string; name: string } | null;

const patchFor = (change: ScheduleChange): DraftPatch => {
  switch (change.kind) {
    case 'timing':
      return { timing: change.timing };
    case 'meeting':
      return { meetings: [change.meeting] };
    case 'meetings':
      return { meetings: change.meetings };
    case 'remove':
      return { removeMeetings: [change.date] };
  }
};

/**
 * Before the order is drawn: title, timing, dates and who is in.
 * After it is drawn: what was drawn, and "Redraw" while nobody has been revealed.
 * No drawn order is shown here.
 */
export function Setup({ desk, draw, locked, go }: DrawViewProps) {
  const { workspace, press, busy } = desk;
  const [title, setTitle] = useState(draw.title);
  const [titleFor, setTitleFor] = useState(draw.title);
  if (titleFor !== draw.title) {
    setTitleFor(draw.title);
    setTitle(draw.title);
  }
  const [asking, setAsking] = useState<Asking>(null);
  const [reason, setReason] = useState<ExclusionReason>('excused');
  const [backOn, setBackOn] = useState('');

  const inactive = workspace.presentation?.inactive ?? [];
  const labels = rosterLabels(workspace.students);
  const isDraft = draw.status === 'draft';
  const disabled = locked || busy;
  const { inputs, leftOut } = eligibleForDraw(workspace.students, inactive, draw.exclusions);
  const perMeeting = slotsFor(draw.timing);
  const meetingsNeeded = inputs.length === 0 ? 0 : perMeeting > 0 ? Math.ceil(inputs.length / perMeeting) : null;
  const planned = draw.meetings.filter((meeting) => meeting.state === 'planned').length;
  const everyone = [...workspace.students].sort((a, b) => (labels.get(a.id) ?? a.name).localeCompare(labels.get(b.id) ?? b.name, undefined, { numeric: true }));

  const saveTitle = (event: FormEvent) => {
    event.preventDefault();
    press(({ store, classId, token }) => renameDraw(store, classId, token, draw.id, title));
  };

  const confirm = async () => {
    const question = asking;
    if (!question) return;
    if (question.kind === 'draw' || question.kind === 'redraw') {
      const ok = await press(({ store, classId, token, now }) => drawTheOrder(store, classId, token, draw.id, { now }), question.kind === 'draw' ? 'Saved. The order is drawn.' : 'Saved. The order was redrawn. The earlier order is kept in the record.');
      setAsking(null);
      if (ok) go({ draw: draw.id, view: 'run' });
    } else if (question.kind === 'discard') {
      const ok = await press(({ store, classId, token }) => discardDraft(store, classId, token, draw.id), 'Saved. The draft was discarded.');
      setAsking(null);
      if (ok) go({ draw: null, view: 'home' });
    } else {
      await press(({ store, classId, token }) =>
        changeDraft(store, classId, token, draw.id, { exclusions: [{ studentId: question.studentId, reason, backOn: isDateKey(backOn) ? backOn : null }] })
      );
      setAsking(null);
    }
  };

  const titleForm = (
    <form onSubmit={saveTitle} className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="eyebrow">Title (students see this on the Run view)</span>
        <input className="field" value={title} maxLength={PRESENTATION_LIMITS.titleLength} onChange={(e) => setTitle(e.target.value)} disabled={disabled} data-testid="draw-title-input" />
      </label>
      <button type="submit" className="btn" disabled={disabled || title.trim() === '' || title.trim() === draw.title} data-testid="save-title">
        Save title
      </button>
    </form>
  );

  if (!isDraft) {
    const order = draw.order;
    const redrawsLeft = order ? PRESENTATION_LIMITS.redraws - order.superseded.length : 0;
    const carried = order?.rule === 'carried-over';
    return (
      <div className="space-y-5" data-testid="order-view">
        {titleForm}
        <section className="panel" aria-labelledby="order-heading">
          <h3 id="order-heading" className="text-xl font-bold">
            The order
          </h3>
          <p className="mt-2" data-testid="order-summary">
            {carried
              ? `This order was carried over from another class with ${plural(draw.entries.length, 'presenter')}. It keeps the order it had there.`
              : `The order was drawn with ${plural(order?.inputIds.length ?? 0, 'presenter')} and is fixed.`}{' '}
            {draw.entries.length > (order?.inputIds.length ?? 0) ? `${plural(draw.entries.length - (order?.inputIds.length ?? 0), 'presenter was', 'presenters were')} added to the end afterwards. ` : ''}
            Every order is kept in the record.
          </p>
          <p className="mt-2 text-sm text-ink-dim">{HIDDEN_NOT_LOCKED}</p>
          {draw.status === 'ready' && !carried ? (
            <div className="mt-3">
              <p data-testid="redraws-left">
                Nobody has been revealed yet, so the order can still be redrawn. {plural(Math.max(0, redrawsLeft), 'redraw')} left. The previous order stays in the record.
              </p>
              <button type="button" className="btn mt-2" disabled={disabled || redrawsLeft <= 0} onClick={() => setAsking({ kind: 'redraw' })} data-testid="redraw">
                Redraw…
              </button>
            </div>
          ) : (
            <p className="mt-3 text-ink-dim" data-testid="redraw-closed">
              {carried ? 'A carried-over order cannot be redrawn.' : 'The order can no longer be redrawn, because a presenter has been revealed or the draw has moved on.'}
            </p>
          )}
        </section>
        {asking?.kind === 'redraw' && (
          <ConfirmDialog title="Redraw the order?" confirmLabel="Redraw the order" busy={busy} confirmDisabled={locked} onConfirm={confirm} onCancel={() => setAsking(null)} testId="redraw-dialog">
            <p>A new random order replaces the current one. This cannot be undone.</p>
            <p>The current order is not deleted. It stays in the record, marked as replaced.</p>
            <p>
              {plural(Math.max(0, redrawsLeft), 'redraw')} left for this draw, this one included. After the first presenter is revealed the order cannot be redrawn at all.
            </p>
          </ConfirmDialog>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="setup-view">
      {titleForm}

      <section className="panel">
        <ScheduleEditor
          timing={draw.timing}
          meetings={draw.meetings}
          disabled={disabled}
          allowSeveral
          verb="Save"
          onChange={(change) => press(({ store, classId, token }) => changeDraft(store, classId, token, draw.id, patchFor(change)))}
        />
      </section>

      <section className="panel" aria-labelledby="who-heading">
        <h3 id="who-heading" className="text-xl font-bold">
          Who is in this draw
        </h3>
        <p className="mt-1 text-sm text-ink-dim">
          Everyone on the roster is in unless you leave them out here, or they are marked as not presenting in this class. The wheel's "In queue" checkbox has no effect on a draw.
        </p>
        {everyone.length === 0 ? (
          <p className="mt-2">
            This class has no students yet. Add them on the Classes page.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-line" data-testid="draft-people">
            {everyone.map((student) => {
              const off = inactive.find((item) => item.studentId === student.id);
              const exclusion = draw.exclusions.find((item) => item.studentId === student.id);
              const name = labels.get(student.id) ?? student.name;
              return (
                <li key={student.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-student={student.id}>
                  <span>
                    <span className="font-semibold">{name}</span>
                    <span className="block text-sm text-ink-dim" data-testid="draft-person-state">
                      {off
                        ? `Not presenting in this class (${INACTIVE_REASON_LABEL[off.reason]}). Not placed in the order.`
                        : exclusion
                          ? exclusion.backOn
                            ? `Left out until ${longDate(exclusion.backOn)} (${EXCLUSION_REASON_LABEL[exclusion.reason]}). Placed in the order, and passed over until that day.`
                            : `Left out of this draw (${EXCLUSION_REASON_LABEL[exclusion.reason]}). Not placed in the order.`
                          : 'In the draw.'}
                    </span>
                  </span>
                  {!off &&
                    (exclusion ? (
                      <button
                        type="button"
                        className="btn"
                        disabled={disabled}
                        onClick={() => press(({ store, classId, token }) => changeDraft(store, classId, token, draw.id, { removeExclusions: [student.id] }))}
                        aria-label={`Put ${name} back in this draw`}
                      >
                        Put back in
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn"
                        disabled={disabled}
                        onClick={() => {
                          setReason('excused');
                          setBackOn('');
                          setAsking({ kind: 'exclude', studentId: student.id, name });
                        }}
                        aria-label={`Leave ${name} out of this draw`}
                      >
                        Leave out…
                      </button>
                    ))}
                </li>
              );
            })}
          </ul>
        )}
        <button type="button" className="btn mt-3" onClick={() => go({ draw: null, view: 'students' })}>
          Who is presenting in this class…
        </button>
      </section>

      <section className="panel" aria-labelledby="summary-heading">
        <h3 id="summary-heading" className="text-xl font-bold">
          Ready to draw?
        </h3>
        <p className="mt-2" data-testid="draft-summary">
          {plural(inputs.length, 'student')} will be placed in the order. {leftOut.length > 0 ? `${plural(leftOut.length, 'student is', 'students are')} left out. ` : ''}
          {meetingsNeeded === null
            ? 'With this timing no presentation fits in a meeting.'
            : `${plural(meetingsNeeded, 'meeting is', 'meetings are')} needed at ${plural(perMeeting, 'presentation')} per meeting. ${plural(planned, 'date is', 'dates are')} entered.`}
        </p>
        <p className="mt-2 text-sm text-ink-dim" data-testid="hidden-not-locked">
          {HIDDEN_NOT_LOCKED}
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="btn btn-primary text-lg" disabled={disabled || inputs.length === 0} onClick={() => setAsking({ kind: 'draw' })} data-testid="draw-the-order">
            Draw the order…
          </button>
          <button type="button" className="btn" disabled={disabled} onClick={() => setAsking({ kind: 'discard' })} data-testid="discard-draft">
            Discard this draft…
          </button>
        </div>
      </section>

      {asking?.kind === 'draw' && (
        <ConfirmDialog title="Draw the order?" confirmLabel="Draw the order" busy={busy} confirmDisabled={locked} onConfirm={confirm} onCancel={() => setAsking(null)} testId="draw-dialog">
          <p data-testid="draw-dialog-count">
            {plural(inputs.length, 'student')} will be put into a random order.
            {leftOut.length > 0 ? ` ${plural(leftOut.length, 'student is', 'students are')} left out and will not be in it.` : ''}
          </p>
          <p>Once drawn, the order is fixed. Nobody can rearrange it, and it is not drawn again when you reload.</p>
          <p>
            It can be redrawn up to {PRESENTATION_LIMITS.redraws} times, and only until the first presenter is revealed. Every order, including one that is replaced, is kept in the record.
          </p>
          <p className="text-sm text-ink-dim">{HIDDEN_NOT_LOCKED}</p>
        </ConfirmDialog>
      )}
      {asking?.kind === 'discard' && (
        <ConfirmDialog title="Discard this draft?" confirmLabel="Discard the draft" danger busy={busy} confirmDisabled={locked} onConfirm={confirm} onCancel={() => setAsking(null)} testId="discard-dialog">
          <p>The draft "{draw.title}" has no drawn order. Its title, timing, dates and exclusions will be removed. This cannot be undone.</p>
        </ConfirmDialog>
      )}
      {asking?.kind === 'exclude' && (
        <ConfirmDialog title={`Leave ${asking.name} out of this draw?`} confirmLabel="Leave out" busy={busy} confirmDisabled={locked} onConfirm={confirm} onCancel={() => setAsking(null)} testId="exclude-dialog">
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Reason</span>
            <select className="field" value={reason} onChange={(e) => setReason(e.target.value as ExclusionReason)}>
              {EXCLUSION_REASONS.map((key) => (
                <option key={key} value={key}>
                  {EXCLUSION_REASON_LABEL[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Back on (optional)</span>
            <input className="field" type="date" value={backOn} onChange={(e) => setBackOn(e.target.value)} />
          </label>
          <p className="text-sm text-ink-dim">
            With no date, they are not placed in the order. With a date, they are placed in the order like everyone else and passed over until that day.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
