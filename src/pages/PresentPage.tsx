import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { StorageBadge } from '../components/StorageBadge';
import { Continuation } from '../components/present/Continuation';
import { MISSING_NOTICE } from '../components/present/failure';
import { PresentBoundary } from '../components/present/PresentBoundary';
import { Home } from '../components/present/Home';
import { People } from '../components/present/People';
import type { Destination, PresentView } from '../components/present/props';
import { Record as RecordView } from '../components/present/Record';
import { RunConsole } from '../components/present/RunConsole';
import { Schedule } from '../components/present/Schedule';
import { Setup } from '../components/present/Setup';
import { Students } from '../components/present/Students';
import { useConsole } from '../components/present/useConsole';
import { longDate, titleOf } from '../components/present/view';
import { useData } from '../data/context';
import { DRAW_STATUS_LABEL, damagedNotice, screenNotice, type PresentScreen } from '../presentation/describe';
import type { PresentationData, PresentationDraw } from '../presentation/types';
import { drawIsConsistent, validatePresentation } from '../presentation/validate';

const DRAW_VIEWS: PresentView[] = ['run', 'schedule', 'people', 'setup', 'record'];
const VIEW_LABEL: Record<PresentView, string> = {
  home: 'All draws',
  students: 'Who is presenting',
  run: 'Run',
  schedule: 'Schedule',
  people: 'Who is in',
  setup: 'Order',
  record: 'Record',
};
/** Which wording about the projector each view carries. Only Run may be mirrored, and only while Peek is not held. */
const SCREEN_OF: Record<PresentView, PresentScreen> = {
  home: 'home',
  students: 'eligibility',
  run: 'run',
  schedule: 'schedule',
  people: 'eligibility',
  setup: 'setup',
  record: 'record',
};

/**
 * Shown when the class could not be read from storage. Until a read succeeds
 * the page does not know what storage holds, so it says so and offers one
 * thing: to read again. If the class was never read, nothing of it is shown.
 */
function UnreadNotice({ reason, busy, onRetry }: { reason: string | null; busy: boolean; onRetry(): Promise<void> }) {
  return (
    <div className="rounded-xl border-2 border-bad bg-bad/10 p-4" role="alert" data-testid="class-unread">
      <p className="font-bold text-bad">This class could not be read from browser storage ({reason ?? 'no reason was given'}).</p>
      <p className="mt-1">Nothing here can be changed until it has been read. Nothing was changed by this.</p>
      <button type="button" className="btn mt-3" disabled={busy} onClick={() => void onRetry()} data-testid="read-again">
        Read this class again
      </button>
    </div>
  );
}

/** The draws in a stored record, whatever state the record is in. */
function drawsOf(data: PresentationData | undefined): PresentationDraw[] {
  const list: unknown = data?.draws;
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is PresentationDraw => typeof item === 'object' && item !== null && typeof (item as { id?: unknown }).id === 'string');
}

/**
 * Presentations: the teacher's console for Presentation Draw.
 *
 * Local only. It reads and writes the classes stored in this browser, through
 * the presentation services, and never contacts a backend in either mode.
 * The address holds ids only: no name or title is ever put in it.
 */
export const PresentPage = () => {
  const { workspace } = useData();
  /** A message that must survive switching to another class, such as "Continued in ...". */
  const [flash, setFlash] = useState<string | null>(null);
  // Rebuilt from scratch for each class, so nothing shown for one class can be pressed against another.
  return <PresentDesk key={workspace.id} flash={flash} setFlash={setFlash} />;
};

function PresentDesk({ flash, setFlash }: { flash: string | null; setFlash(text: string | null): void }) {
  const { mode, store, workspaces, workspace: selected, storageProblem, selectWorkspace } = useData();
  const desk = useConsole(selected, flash);
  const [params, setParams] = useSearchParams();
  const { workspace, status, loading, missing } = desk;

  // The message was handed to this page when it opened. It is shown once.
  useEffect(() => {
    if (flash) setFlash(null);
  }, [flash, setFlash]);

  const data = workspace.presentation;
  const check = useMemo(() => (data ? validatePresentation(data) : null), [data]);
  const damaged = check !== null && !check.ok;
  // A record that does not check out may hold anything, so nothing about its shape is assumed.
  const draws = useMemo(() => drawsOf(data), [data]);
  const damagedDraws = useMemo(() => {
    const found = new Map<string, string>();
    if (damaged) {
      for (const draw of draws) {
        const result = drawIsConsistent(draw);
        if (!result.ok) found.set(draw.id, result.problem);
      }
    }
    return found;
  }, [damaged, draws]);
  const moved = !!data?.movedTo;
  // Nothing may be pressed against a class this page has not just read from storage.
  const unread = desk.unread !== null;
  const locked = loading || missing || unread || damaged || moved;

  const drawId = params.get('draw');
  const draw = drawId ? (draws.find((candidate) => candidate.id === drawId) ?? null) : null;
  const asked = params.get('view');
  let view: PresentView;
  if (!draw) view = asked === 'students' ? 'students' : 'home';
  else if (damagedDraws.has(draw.id)) view = 'record';
  else if (draw.status === 'draft') view = 'setup';
  else view = DRAW_VIEWS.includes(asked as PresentView) ? (asked as PresentView) : 'run';

  const go = (to: Destination) => {
    const next = new URLSearchParams();
    const target = to.draw === undefined ? drawId : to.draw;
    if (target) next.set('draw', target);
    if (to.view && to.view !== 'home' && !(target && to.view === 'run')) next.set('view', to.view);
    setParams(next);
  };

  const openClass = (id: string, keepDraw: boolean) => {
    selectWorkspace(id);
    const next = new URLSearchParams();
    if (keepDraw && drawId) next.set('draw', drawId);
    setParams(next);
  };

  const onContinued = async (destinationId: string) => {
    // The new class was created in the same storage step that froze this one. Read its name to say so.
    const created = await store.getWorkspace(destinationId).catch(() => null);
    const carried = !!created?.presentation?.draws.some((candidate) => candidate.id === drawId);
    setFlash(`Saved. Continued in "${created?.name ?? 'the new class'}". "${workspace.name}" keeps the full record.`);
    openClass(destinationId, carried);
  };

  const notice = screenNotice(SCREEN_OF[view]);
  const tabs: PresentView[] = draw && !damagedDraws.has(draw.id) ? (draw.status === 'draft' ? ['setup'] : DRAW_VIEWS) : [];
  const statusTone =
    status.kind === 'failed' ? 'border-bad bg-bad/20 text-bad' : status.kind === 'saved' ? 'border-good bg-good/15 text-good' : status.kind === 'notice' ? 'border-sun bg-sun/15' : 'border-line bg-panel text-ink-dim';

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6" data-testid="present-page" data-view={view} data-loading={loading}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold text-sun">Presentations</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/classes" className="btn">
            Classes
          </Link>
          <Link to="/spin" className="btn btn-primary">
            Back to spinner
          </Link>
        </div>
      </header>

      <StorageBadge revision={data?.rev ?? 0} />

      {mode === 'connected' && (
        <p className="rounded-xl border border-sun bg-sun/10 p-4" data-testid="present-connected-note">
          Connected Mode is on, so the spinner is using your Google Sheet. Presentations are separate: they use the classes stored in this browser, and nothing here is sent to the Sheet.
        </p>
      )}

      {(storageProblem || !store.persistent) && (
        <p className="rounded-xl border-2 border-bad bg-bad/10 p-4 font-semibold text-bad" role="alert" data-testid="storage-problem">
          {storageProblem ?? 'This browser is not keeping data after the tab closes.'} Presentation progress will be lost when this tab closes.
        </p>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="eyebrow">Class</span>
          <select className="field" value={workspace.id} onChange={(e) => openClass(e.target.value, false)} disabled={desk.busy} data-testid="present-class">
            {workspaces.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </select>
        </label>
        <p data-testid="today-line">Today is {longDate(desk.today)}.</p>
      </div>

      {desk.dayChanged && (
        <p className="rounded-xl border-2 border-sun bg-sun/10 p-3 font-semibold" role="status" data-testid="day-changed">
          The date changed while this page was open. Absences and "today" now mean {longDate(desk.today)}.
        </p>
      )}

      <div className="sticky top-0 z-10">
        <p
          className={`rounded-xl border-2 px-4 py-2 text-lg font-bold ${statusTone}`}
          role={status.kind === 'failed' ? 'alert' : 'status'}
          data-testid="save-status"
          tabIndex={-1}
          data-focus-fallback
          data-kind={status.kind}
          data-count={desk.statusCount}
        >
          {status.kind === 'idle' && 'Nothing has been changed on this page yet.'}
          {status.kind === 'saving' && 'Saving…'}
          {(status.kind === 'saved' || status.kind === 'failed' || status.kind === 'notice') && status.text}
        </p>
      </div>

      {loading ? (
        <p className="text-ink-dim" role="status" data-testid="present-loading">
          Reading this class from browser storage…
        </p>
      ) : missing ? (
        <div className="rounded-xl border-2 border-bad bg-bad/10 p-4" role="alert" data-testid="class-missing">
          <p className="font-bold text-bad">{MISSING_NOTICE}</p>
          <p className="mt-1">
            If it was deleted or replaced, it may be under Recovery on the{' '}
            <Link to="/classes" className="underline">
              Classes page
            </Link>
            . Or choose another class above.
          </p>
        </div>
      ) : unread && !desk.everRead ? (
        <UnreadNotice reason={desk.unread} busy={desk.busy} onRetry={desk.reload} />
      ) : (
        <>
          {unread && <UnreadNotice reason={desk.unread} busy={desk.busy} onRetry={desk.reload} />}
          {damaged && check && !check.ok && (
            <div className="rounded-xl border-2 border-bad bg-bad/10 p-4" role="alert" data-testid="damaged-banner">
              <h2 className="text-xl font-bold text-bad">Presentations in this class are read-only</h2>
              <ul className="mt-2 list-disc space-y-1 pl-6">
                {damagedNotice(check.problems[0] ?? '').map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <Link to="/classes" className="btn mt-3">
                Open the Classes page
              </Link>
            </div>
          )}

          {/* In a boundary of its own: a damaged class-level field must not take the page down with it. */}
          <PresentBoundary>
            <Continuation desk={desk} damaged={damaged} onContinued={onContinued} onOpenClass={(id) => openClass(id, true)} />
          </PresentBoundary>

          {drawId && !draw && (
            <p className="rounded-xl border border-sun bg-sun/10 p-3" role="status" data-testid="draw-not-here">
              That draw is not in this class. Showing all draws.
            </p>
          )}

          {draw && (
            <div className="flex flex-wrap items-center justify-between gap-3" data-testid="draw-header" data-status={draw.status}>
              <div className="min-w-0">
                <h2 className="break-words text-3xl font-bold">{titleOf(draw)}</h2>
                <p className="text-ink-dim" data-testid="draw-header-status">
                  {damagedDraws.has(draw.id) ? "This draw's stored record does not check out." : DRAW_STATUS_LABEL[draw.status]}
                </p>
              </div>
              <nav aria-label="Views of this draw" className="flex flex-wrap gap-2">
                <button type="button" className="btn" onClick={() => go({ draw: null, view: 'home' })} data-testid="tab-home">
                  All draws
                </button>
                {tabs.map((tab) => (
                  <button key={tab} type="button" className={`btn ${tab === view ? 'border-sun text-sun' : ''}`} aria-current={tab === view ? 'page' : undefined} onClick={() => go({ view: tab })} data-testid={`tab-${tab}`}>
                    {tab === 'setup' && draw.status === 'draft' ? 'Setup' : VIEW_LABEL[tab]}
                  </button>
                ))}
              </nav>
            </div>
          )}
          {!draw && view === 'students' && (
            <nav aria-label="Presentations" className="flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => go({ draw: null, view: 'home' })} data-testid="tab-home">
                All draws
              </button>
            </nav>
          )}

          {view !== 'record' && (
            <p className={view === 'run' ? 'text-sm text-good' : 'text-sm text-ink-dim'} data-testid="screen-notice" data-screen={SCREEN_OF[view]}>
              {notice}
            </p>
          )}

          <PresentBoundary key={`${view}:${draw?.id ?? ''}`}>
          {view === 'home' && <Home desk={desk} locked={locked} go={go} damaged={damagedDraws} />}
          {view === 'students' && <Students desk={desk} locked={locked} go={go} />}
          {draw && view === 'setup' && <Setup key={draw.id} desk={desk} draw={draw} locked={locked} go={go} />}
          {draw && view === 'run' && <RunConsole key={draw.id} desk={desk} draw={draw} locked={locked} go={go} />}
          {draw && view === 'schedule' && <Schedule key={draw.id} desk={desk} draw={draw} locked={locked} go={go} />}
          {draw && view === 'people' && <People key={draw.id} desk={desk} draw={draw} locked={locked} go={go} />}
          {draw && view === 'record' && <RecordView key={draw.id} desk={desk} draw={draw} locked={locked} go={go} damage={damagedDraws.get(draw.id) ?? null} />}
          </PresentBoundary>
        </>
      )}
    </div>
  );
}
