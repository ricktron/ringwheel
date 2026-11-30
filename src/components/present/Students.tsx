import { useState } from 'react';
import { setStudentPresenting } from '../../data/local/presentations';
import { INACTIVE_REASON_LABEL } from '../../presentation/describe';
import { INACTIVE_REASONS, type InactiveReason } from '../../presentation/types';
import { ConfirmDialog } from './ConfirmDialog';
import type { ViewProps } from './props';
import { plural, rosterLabels } from './view';

/**
 * Class level: who presents in this class at all.
 *
 * Separate from the wheel. The roster's "In queue" checkbox is shown for
 * information, is never changed here, and has no effect on a draw.
 */
export function Students({ desk, locked }: ViewProps) {
  const { workspace, press, busy } = desk;
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null);
  const [reason, setReason] = useState<InactiveReason>('teacher_choice');
  const inactive = workspace.presentation?.inactive ?? [];
  const labels = rosterLabels(workspace.students);
  const students = [...workspace.students].sort((a, b) => (labels.get(a.id) ?? a.name).localeCompare(labels.get(b.id) ?? b.name, undefined, { numeric: true }));
  const gone = inactive.filter((item) => !workspace.students.some((student) => student.id === item.studentId)).length;
  const disabled = locked || busy;

  return (
    <div className="space-y-5" data-testid="students-view">
      <section className="panel" aria-labelledby="students-heading">
        <h2 id="students-heading" className="text-2xl font-bold">
          Who is presenting in this class
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-ink-dim">
          <li>Everyone on the roster presents unless you say otherwise here.</li>
          <li>A student marked as not presenting is left out of new draws, and passed over in orders already drawn. Their place in a drawn order is kept.</li>
          <li>This is separate from the wheel. "In queue" on the Classes page is not changed here, and has no effect on a draw.</li>
        </ul>
        {students.length === 0 ? (
          <p className="mt-3">This class has no students yet. Add them on the Classes page.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line" data-testid="class-eligibility">
            {students.map((student) => {
              const off = inactive.find((item) => item.studentId === student.id);
              const name = labels.get(student.id) ?? student.name;
              return (
                <li key={student.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-student={student.id} data-presenting={!off}>
                  <span>
                    <span className="font-semibold">{name}</span>
                    <span className="block text-sm text-ink-dim">
                      {off ? `Not presenting in this class (${INACTIVE_REASON_LABEL[off.reason]}).` : 'Presenting.'}
                      {!student.active && <span data-testid="queue-note"> Spin queue: off.</span>}
                    </span>
                  </span>
                  {off ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={disabled}
                      onClick={() => press(({ store, classId, token, now }) => setStudentPresenting(store, classId, token, student.id, true, 'teacher_choice', now))}
                      aria-label={`${name} is presenting again`}
                    >
                      Presenting again
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      disabled={disabled}
                      onClick={() => {
                        setReason('teacher_choice');
                        setAsking({ id: student.id, name });
                      }}
                      aria-label={`${name} is not presenting in this class`}
                    >
                      Not presenting…
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {gone > 0 && (
          <p className="mt-3 text-sm text-ink-dim" data-testid="gone-note">
            {plural(gone, 'student')} marked as not presenting {gone === 1 ? 'is' : 'are'} no longer on the roster.
          </p>
        )}
      </section>

      {asking && (
        <ConfirmDialog
          title={`${asking.name} is not presenting in this class?`}
          confirmLabel="Mark as not presenting"
          busy={busy} confirmDisabled={locked}
          onConfirm={async () => {
            const { id } = asking;
            await press(({ store, classId, token, now }) => setStudentPresenting(store, classId, token, id, false, reason, now));
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
          testId="inactive-dialog"
        >
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Reason</span>
            <select className="field" value={reason} onChange={(e) => setReason(e.target.value as InactiveReason)}>
              {INACTIVE_REASONS.map((key) => (
                <option key={key} value={key}>
                  {INACTIVE_REASON_LABEL[key]}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-ink-dim">This applies to every draw in this class until you change it. The roster and the wheel are not changed.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
