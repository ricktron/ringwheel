import { useState } from 'react';
import { performAction } from '../../data/local/presentations';
import { act, type DrawAction } from '../../presentation/actions';
import type { Timing } from '../../presentation/types';
import type { DrawViewProps, ScheduleChange } from './props';
import { ScheduleEditor } from './ScheduleEditor';
import { longDate, plural, scheduleSentences, scheduleSummary, type ScheduleSummary } from './view';

type ScheduleAction = Extract<DrawAction, { type: 'schedule' }>;

interface Proposal {
  action: ScheduleAction;
  what: string;
  /** The draw's log length when the preview was made. A preview of an older state is dropped. */
  madeAt: number;
  before: ScheduleSummary;
  after: ScheduleSummary | null;
  orderUnchanged: boolean;
  problem: string | null;
}

function actionFor(change: ScheduleChange, current: Timing): { action: ScheduleAction; what: string } | null {
  switch (change.kind) {
    case 'timing': {
      const changed: Partial<Timing> = {};
      for (const key of Object.keys(current) as (keyof Timing)[]) if (change.timing[key] !== current[key]) changed[key] = change.timing[key];
      return Object.keys(changed).length === 0 ? null : { action: { type: 'schedule', timing: changed }, what: 'Change the timing' };
    }
    case 'meeting':
      return { action: { type: 'schedule', meeting: change.meeting }, what: `Set the meeting on ${longDate(change.meeting.date)}` };
    case 'remove':
      return { action: { type: 'schedule', remove: change.date }, what: `Remove the meeting on ${longDate(change.date)}` };
    case 'meetings':
      return null;
  }
}

/**
 * The schedule of a drawn order, as counts. No name and no place in the order
 * is shown. A change is previewed first: the order itself never changes.
 */
export function Schedule({ desk, draw, locked }: DrawViewProps) {
  const { workspace, press, busy, today } = desk;
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const ctx = { roster: workspace.students, inactive: workspace.presentation?.inactive ?? [], today };
  const summary = scheduleSummary(draw, ctx);
  const disabled = locked || busy || draw.status === 'archived';
  // A preview describes the draw as it was when the preview was made.
  const current = proposal && proposal.madeAt === draw.events.length ? proposal : null;

  const preview = (change: ScheduleChange) => {
    const planned = actionFor(change, draw.timing);
    if (!planned) return;
    let after: ScheduleSummary | null = null;
    let problem: string | null = null;
    let orderUnchanged = true;
    try {
      // Worked out in memory only. Nothing is stored until "Save this change".
      const next = act(draw, planned.action, { ...ctx, at: new Date().toISOString() });
      after = scheduleSummary(next, ctx);
      orderUnchanged = JSON.stringify(next.sequence) === JSON.stringify(draw.sequence) && JSON.stringify(next.order) === JSON.stringify(draw.order);
    } catch (err) {
      problem = err instanceof Error ? err.message : 'That change cannot be made.';
    }
    setProposal({ ...planned, madeAt: draw.events.length, before: summary, after, orderUnchanged, problem });
  };

  const save = async () => {
    if (!current) return;
    const { action } = current;
    await press(({ store, classId, token, now, today: day }) => performAction(store, classId, token, draw.id, action, { now, today: day }));
    setProposal(null);
  };

  const dates = current?.after ? [...new Set([...current.before.meetings, ...current.after.meetings].map((meeting) => meeting.date))].sort() : [];
  const countOn = (side: ScheduleSummary, date: string): string => {
    const meeting = side.meetings.find((item) => item.date === date);
    return meeting ? `${meeting.presenters} of ${meeting.slots}` : 'no meeting';
  };

  return (
    <div className="space-y-5" data-testid="schedule-view">
      <section className="panel" aria-labelledby="estimate-heading">
        <h3 id="estimate-heading" className="text-xl font-bold">
          Estimate from today
        </h3>
        <ul className="mt-2 list-disc space-y-1 pl-6" data-testid="schedule-sentences">
          {scheduleSentences(summary).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {summary.meetings.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left" data-testid="schedule-table">
              <caption className="sr-only">Presenters estimated for each meeting from today on</caption>
              <thead>
                <tr className="eyebrow">
                  <th scope="col" className="py-1 pr-4">
                    Meeting
                  </th>
                  <th scope="col" className="py-1 pr-4">
                    Presenters estimated
                  </th>
                  <th scope="col" className="py-1">
                    Presentations that fit
                  </th>
                </tr>
              </thead>
              <tbody>
                {summary.meetings.map((meeting) => (
                  <tr key={meeting.date} className="border-t border-line" data-date={meeting.date}>
                    <th scope="row" className="py-1 pr-4 font-semibold">
                      {longDate(meeting.date)}
                    </th>
                    <td className="py-1 pr-4">{meeting.presenters}</td>
                    <td className="py-1">{meeting.slots}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-sm text-ink-dim">Estimates are worked out each time they are shown. They are never stored, and they do not show who presents on which date.</p>
      </section>

      {current && (
        <section className="rounded-xl border-2 border-sun bg-sun/10 p-4" aria-labelledby="preview-heading" data-testid="schedule-preview">
          <h3 id="preview-heading" className="text-xl font-bold">
            Preview: {current.what}
          </h3>
          {current.problem || !current.after ? (
            <p className="mt-2 font-semibold text-bad" role="alert">
              This change cannot be made. {current.problem}
            </p>
          ) : (
            <>
              <p className="mt-2 font-semibold" data-testid="preview-order-line">
                {current.orderUnchanged ? 'The drawn order does not change: the same presenters, in the same order.' : 'Warning: this would change the order. Do not save it.'}
              </p>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left">
                  <caption className="sr-only">The schedule before and after this change</caption>
                  <thead>
                    <tr className="eyebrow">
                      <th scope="col" className="py-1 pr-4">
                        What
                      </th>
                      <th scope="col" className="py-1 pr-4">
                        Now
                      </th>
                      <th scope="col" className="py-1">
                        After this change
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-line" data-row="per-meeting">
                      <th scope="row" className="py-1 pr-4 font-semibold">
                        Presentations in a usual meeting
                      </th>
                      <td className="py-1 pr-4">{current.before.perMeeting}</td>
                      <td className="py-1">{current.after.perMeeting}</td>
                    </tr>
                    {dates.map((date) => (
                      <tr key={date} className="border-t border-line" data-row={date}>
                        <th scope="row" className="py-1 pr-4 font-semibold">
                          {longDate(date)}: presenters estimated, of presentations that fit
                        </th>
                        <td className="py-1 pr-4">{countOn(current.before, date)}</td>
                        <td className="py-1">{countOn(current.after as ScheduleSummary, date)}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-line" data-row="unscheduled">
                      <th scope="row" className="py-1 pr-4 font-semibold">
                        Presenters who do not fit in the dates entered
                      </th>
                      <td className="py-1 pr-4">{current.before.unscheduled}</td>
                      <td className="py-1">{current.after.unscheduled}</td>
                    </tr>
                    <tr className="border-t border-line" data-row="needed">
                      <th scope="row" className="py-1 pr-4 font-semibold">
                        More meetings needed
                      </th>
                      <td className="py-1 pr-4">{current.before.meetingsNeeded}</td>
                      <td className="py-1">{current.after.meetingsNeeded}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" disabled={disabled || !current.after || !current.orderUnchanged} onClick={save} data-testid="save-schedule-change">
              Save this change
            </button>
            <button type="button" className="btn" onClick={() => setProposal(null)} data-testid="cancel-schedule-change">
              Cancel
            </button>
          </div>
          <p className="mt-2 text-sm text-ink-dim">Nothing is stored until you press "Save this change". A saved change is recorded and can be undone from the Run view.</p>
        </section>
      )}

      <section className="panel">
        <ScheduleEditor timing={draw.timing} meetings={draw.meetings} disabled={disabled} allowSeveral={false} verb="Preview" onChange={preview} />
        <p className="mt-3 text-sm text-ink-dim">After the order is drawn, dates are added one at a time, so each change can be previewed and undone on its own. {plural(draw.meetings.length, 'date')} entered.</p>
      </section>
    </div>
  );
}
