import { useState } from 'react';
import { toCsv } from '../../data/local/csv';
import { ENTRY_STATUS_LABEL, PASS_OVER_LABEL, RECORD_CSV_NOTE, SKIP_REASON_LABEL, describeClassLogEntry, describeEvent, passedOver, screenNotice } from '../../presentation/describe';
import { verifyOrder } from '../../presentation/draw';
import type { DrawViewProps } from './props';
import { allNames, plural, recordRows } from './view';

/** Hand the record to the browser's download flow. Nothing leaves this computer. The file name holds no name or title. */
function downloadRecord(text: string, day: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `presentation-record-${day}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface RecordProps extends DrawViewProps {
  /** Set when this draw's stored record does not check out. Only the check itself is shown then. */
  damage: string | null;
}

const PAGE = 50;

const clock = (iso: string): string => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : at.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
};

/** True when the order is exactly what its seed gives. Never throws, whatever is stored. */
function checks(order: Parameters<typeof verifyOrder>[0] | null | undefined): boolean {
  try {
    return !!order && verifyOrder(order);
  } catch {
    return false;
  }
}

/**
 * The full record of one draw: the order as drawn, where everyone is now,
 * every replaced order and every action.
 *
 * This is a teacher-only screen. It shows names the class has not seen, so it
 * opens with the warning and nothing else, and the teacher chooses to show it.
 */
export function Record({ desk, draw, damage }: RecordProps) {
  const { workspace } = desk;
  const [shown, setShown] = useState(false);
  const [verified, setVerified] = useState<{ current: boolean; superseded: boolean[] } | null>(null);
  const [pages, setPages] = useState(1);
  const warning = screenNotice('record');

  if (!shown) {
    return (
      <section className="rounded-xl border-2 border-bad bg-bad/10 p-5" data-testid="record-gate">
        <p className="text-xl font-bold text-bad" role="alert" data-testid="teacher-only-warning">
          {warning}
        </p>
        <p className="mt-2">The record lists every presenter in the order that was drawn, including those who have not been revealed. Stop mirroring, or freeze the projector, before you open it.</p>
        <button type="button" className="btn mt-3" onClick={() => setShown(true)} data-testid="show-record">
          Show the record on this screen
        </button>
      </section>
    );
  }

  const order = draw.order;
  const verifyNow = () => setVerified({ current: checks(order), superseded: (order?.superseded ?? []).map((old) => checks({ rule: 'ringwheel-shuffle-v1', ...old })) });
  const carried = order?.rule === 'carried-over';

  const banner = (
    <p className="rounded-xl border-2 border-bad bg-bad/10 p-4 text-lg font-bold text-bad" role="alert" data-testid="teacher-only-warning">
      {warning}
    </p>
  );

  const exportPanel = (
    <section className="panel" aria-labelledby="export-heading">
      <h3 id="export-heading" className="text-xl font-bold">
        Download the record
      </h3>
      <p className="mt-1 text-sm" data-testid="record-csv-note">
        {RECORD_CSV_NOTE}
      </p>
      <p className="mt-1 text-sm text-ink-dim">The file lists every presenter by name, including those who have not been revealed. Keep it private.</p>
      <button type="button" className="btn mt-2" onClick={() => downloadRecord(toCsv(recordRows(draw, workspace.students)), desk.today)} data-testid="record-csv">
        Download the record (CSV)
      </button>
    </section>
  );

  const verifyPanel = (
    <section className="panel" aria-labelledby="verify-heading">
      <h3 id="verify-heading" className="text-xl font-bold">
        Check the order
      </h3>
      <p className="mt-1 text-sm text-ink-dim">
        {carried
          ? 'This order was carried over from another class, where the original random order and its seed are recorded. The check confirms it has not been rearranged here.'
          : 'The order was made once from a stored seed. The check makes the order again from that seed and compares it with what is stored.'}
      </p>
      <button type="button" className="btn mt-2" onClick={verifyNow} disabled={!order} data-testid="verify-order">
        Verify the order
      </button>
      {verified && (
        <ul className="mt-3 space-y-1" data-testid="verify-result" data-ok={verified.current && verified.superseded.every(Boolean)}>
          <li className={verified.current ? 'font-semibold text-good' : 'font-bold text-bad'} data-testid="verify-current">
            {verified.current
              ? carried
                ? 'The carried-over order is exactly as it arrived.'
                : 'The stored order matches its seed.'
              : 'The stored order does NOT match its seed. The seed or the order was changed after it was drawn.'}
          </li>
          {verified.superseded.map((ok, index) => (
            <li key={index} className={ok ? 'text-good' : 'font-bold text-bad'}>
              Replaced order {index + 1}: {ok ? 'matches its seed.' : 'does NOT match its seed.'}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  if (damage !== null || !order || !draw.base) {
    return (
      <div className="space-y-5" data-testid="record-view" data-damaged="true">
        {banner}
        <p className="rounded-xl border-2 border-bad bg-bad/10 p-4" role="alert" data-testid="record-damage">
          This draw's stored record does not check out, so it is not shown in detail. {damage}
        </p>
        {verifyPanel}
      </div>
    );
  }

  const names = allNames(draw, workspace.students);
  const drawnCount = order.inputIds.length;
  const added = draw.entries.map((_, index) => index).filter((index) => index >= drawnCount);
  const places = [...order.drawn, ...added];
  const newestFirst = [...draw.events].reverse();
  const visible = newestFirst.slice(0, pages * PAGE);
  const classLog = workspace.presentation?.classLog ?? [];

  return (
    <div className="space-y-5" data-testid="record-view" data-damaged="false">
      {banner}
      {verifyPanel}
      {exportPanel}

      <section className="panel" aria-labelledby="order-table-heading">
        <h3 id="order-table-heading" className="text-xl font-bold">
          The order as drawn, and where everyone is now
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left" data-testid="record-order">
            <caption className="sr-only">Each presenter's place when the order was drawn, their place now, and their status</caption>
            <thead>
              <tr className="eyebrow">
                <th scope="col" className="py-1 pr-4">
                  {carried ? 'Place on arrival' : 'Place drawn'}
                </th>
                <th scope="col" className="py-1 pr-4">
                  Presenter
                </th>
                <th scope="col" className="py-1 pr-4">
                  Place now
                </th>
                <th scope="col" className="py-1">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {places.map((entryIndex, place) => {
                const entry = draw.entries[entryIndex];
                return (
                  <tr key={entryIndex} className="border-t border-line" data-entry={entryIndex}>
                    <td className="py-1 pr-4">{entryIndex >= drawnCount ? 'Added later' : place + 1}</td>
                    <th scope="row" className="py-1 pr-4 font-semibold">
                      {names.entry(entryIndex)}
                    </th>
                    <td className="py-1 pr-4">{draw.sequence.indexOf(entryIndex) + 1}</td>
                    <td className="py-1">
                      {ENTRY_STATUS_LABEL[entry.status]}
                      {entry.status === 'skipped' && entry.skipReason ? ` (${SKIP_REASON_LABEL[entry.skipReason]})` : ''}
                      {entry.status === 'done' && entry.completedOn ? ` on ${entry.completedOn}` : ''}
                      {entry.revealedAt === null && entry.status !== 'skipped' ? '. Not revealed' : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm text-ink-dim">
          Drawn {clock(order.drawnAt)}.{' '}
          {carried
            ? 'A carried-over order has no seed of its own. The original is in the class it came from.'
            : `Seed ${order.seed}. Rule ${order.rule}.`}
        </p>
        {draw.base.leftOut.length > 0 && (
          <p className="mt-2 text-sm" data-testid="record-left-out">
            Not placed in the order when it was drawn: {draw.base.leftOut.map((item) => `${item.name} (${item.why === 'excluded' ? 'left out of this draw' : 'not presenting in this class'})`).join(', ')}.
          </p>
        )}
      </section>

      <section className="panel" aria-labelledby="superseded-heading">
        <h3 id="superseded-heading" className="text-xl font-bold">
          Replaced orders
        </h3>
        {order.superseded.length === 0 ? (
          <p className="mt-2 text-ink-dim" data-testid="no-superseded">
            This order has not been redrawn.
          </p>
        ) : (
          <ol className="mt-2 space-y-3" data-testid="superseded-list">
            {order.superseded.map((old, index) => (
              <li key={old.drawnAt + index} className="rounded-lg border border-line p-3">
                <p className="font-semibold">
                  Replaced order {index + 1}, drawn {clock(old.drawnAt)}. Seed {old.seed}. {plural(old.inputIds.length, 'presenter')}.
                </p>
                <p className="mt-1 text-sm">{old.drawn.map((position, place) => `${place + 1}. ${names.student(old.inputIds[position])}`).join('  ')}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="panel" aria-labelledby="log-heading">
        <h3 id="log-heading" className="text-xl font-bold">
          Everything that happened
        </h3>
        <p className="mt-1 text-sm text-ink-dim">Newest first. Nothing is ever removed from this list: an undone action stays, followed by its undo.</p>
        <ol className="mt-2 space-y-1" data-testid="record-log">
          {visible.map((event) => (
            <li key={event.n} className="border-t border-line py-1" data-event={event.t}>
              <span className="text-sm text-ink-dim">
                {event.n}. {clock(event.at)}.
              </span>{' '}
              {describeEvent(event, names)}
              {passedOver(event).length > 0 && (
                <span className="block text-sm text-ink-dim">
                  Passed over: {passedOver(event).map((item) => `${names.entry(item.entry)} (${PASS_OVER_LABEL[item.reason]})`).join(', ')}.
                </span>
              )}
            </li>
          ))}
        </ol>
        {visible.length < newestFirst.length && (
          <button type="button" className="btn mt-3" onClick={() => setPages(pages + 1)} data-testid="record-older">
            Show {Math.min(PAGE, newestFirst.length - visible.length)} older
          </button>
        )}
      </section>

      {classLog.length > 0 && (
        <section className="panel" aria-labelledby="class-log-heading">
          <h3 id="class-log-heading" className="text-xl font-bold">
            Class-level changes
          </h3>
          <p className="mt-1 text-sm text-ink-dim">These apply to every draw in this class.</p>
          <ol className="mt-2 space-y-1" data-testid="class-log">
            {[...classLog].reverse().map((entry) => (
              <li key={entry.n} className="border-t border-line py-1">
                <span className="text-sm text-ink-dim">{clock(entry.at)}.</span> {describeClassLogEntry(entry, names)}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
