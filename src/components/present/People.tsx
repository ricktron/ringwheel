import { useState } from 'react';
import { performAction } from '../../data/local/presentations';
import type { DrawAction } from '../../presentation/actions';
import { ENTRY_STATUS_LABEL, EXCLUSION_REASON_LABEL, PASS_OVER_LABEL } from '../../presentation/describe';
import { EXCLUSION_REASONS, isDateKey, type ExclusionReason } from '../../presentation/types';
import { ConfirmDialog } from './ConfirmDialog';
import type { DrawViewProps } from './props';
import { longDate, peopleRows, type PersonRow } from './view';

/**
 * Who is in a drawn order, by name. A student who joined the class later is
 * offered "Add to the end" or "Leave out". Nobody's place in the order is shown.
 */
export function People({ desk, draw, locked, go }: DrawViewProps) {
  const { workspace, press, busy, today } = desk;
  const [asking, setAsking] = useState<PersonRow | null>(null);
  const [reason, setReason] = useState<ExclusionReason>('excused');
  const [backOn, setBackOn] = useState('');
  const ctx = { roster: workspace.students, inactive: workspace.presentation?.inactive ?? [], today };
  const rows = peopleRows(draw, workspace.students, ctx);
  const disabled = locked || busy || draw.status === 'archived';
  const joined = rows.filter((row) => row.entry === null && !row.exclusion);

  const act = (action: DrawAction, saved?: string) => press(({ store, classId, token, now, today: day }) => performAction(store, classId, token, draw.id, action, { now, today: day }), saved);

  const stateOf = (row: PersonRow): string => {
    const parts: string[] = [];
    if (row.entry === null) parts.push('On the roster, not in this draw');
    else parts.push(`In the order: ${ENTRY_STATUS_LABEL[draw.entries[row.entry].status].toLowerCase()}`);
    if (!row.onRoster) parts.push('no longer on the roster, so passed over. Skip them in the Run view when they will not present');
    if (row.notPresentingInClass) parts.push('not presenting in this class');
    if (row.exclusion) {
      parts.push(
        row.exclusion.backOn
          ? `left out until ${longDate(row.exclusion.backOn)} (${EXCLUSION_REASON_LABEL[row.exclusion.reason]})`
          : `left out of this draw (${EXCLUSION_REASON_LABEL[row.exclusion.reason]})`
      );
    }
    const waiting = row.entry !== null && ['waiting', 'on_deck'].includes(draw.entries[row.entry].status);
    if (waiting && row.passOver) parts.push(`passed over today: ${PASS_OVER_LABEL[row.passOver]}`);
    return `${parts.join('. ')}.`;
  };

  return (
    <div className="space-y-5" data-testid="people-view">
      {joined.length > 0 && (
        <p className="rounded-xl border-2 border-sun bg-sun/10 p-4" data-testid="joined-note">
          {joined.length === 1 ? 'One student is' : `${joined.length} students are`} on the roster but not in this draw. For each, choose "Add to the end" or "Leave out". Nobody else's place changes.
        </p>
      )}
      <section className="panel" aria-labelledby="people-heading">
        <h3 id="people-heading" className="text-xl font-bold">
          Who is in this draw
        </h3>
        <p className="mt-1 text-sm text-ink-dim">In alphabetical order. A student who is left out or not presenting keeps their place in the order and is passed over until that ends.</p>
        <ul className="mt-3 divide-y divide-line" data-testid="people-list">
          {rows.map((row) => (
            <li key={row.studentId} className="flex flex-wrap items-center justify-between gap-2 py-2" data-student={row.studentId} data-in-draw={row.entry !== null}>
              <span>
                <span className="font-semibold">{row.name}</span>
                <span className="block text-sm text-ink-dim" data-testid="person-state">
                  {stateOf(row)}
                </span>
              </span>
              <span className="flex flex-wrap gap-2">
                {row.entry === null && !row.exclusion && (
                  <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => act({ type: 'add_later', studentId: row.studentId })} aria-label={`Add ${row.name} to the end of the order`}>
                    Add to the end
                  </button>
                )}
                {row.exclusion ? (
                  <button type="button" className="btn" disabled={disabled} onClick={() => act({ type: 'include', studentId: row.studentId })} aria-label={`Put ${row.name} back in this draw`}>
                    Put back in
                  </button>
                ) : (
                  row.onRoster && (
                    <button
                      type="button"
                      className="btn"
                      disabled={disabled}
                      onClick={() => {
                        setReason('excused');
                        setBackOn('');
                        setAsking(row);
                      }}
                      aria-label={`Leave ${row.name} out of this draw`}
                    >
                      Leave out…
                    </button>
                  )
                )}
              </span>
            </li>
          ))}
        </ul>
        <button type="button" className="btn mt-3" onClick={() => go({ draw: null, view: 'students' })}>
          Who is presenting in this class…
        </button>
      </section>

      {asking && (
        <ConfirmDialog
          title={`Leave ${asking.name} out of this draw?`}
          confirmLabel="Leave out"
          busy={busy} confirmDisabled={locked}
          onConfirm={async () => {
            await act({ type: 'exclude', studentId: asking.studentId, reason, backOn: isDateKey(backOn) ? backOn : null });
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
          testId="exclude-dialog"
        >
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
            {asking.entry === null
              ? 'They are recorded as left out, so this draw stops asking about them.'
              : 'They keep their place in the order and are passed over, until the date if you give one, or until you put them back in.'}{' '}
            This is recorded and can be undone.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
