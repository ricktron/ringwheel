/**
 * The Presentations page's connection to browser storage.
 *
 * It holds the class exactly as storage last returned it, and it is the one
 * place a press is turned into a write. The rules it keeps:
 *
 * - "Saved." is shown only after storage has accepted the write.
 * - A press carries the token of the class as this page was showing it. If
 *   the class changed elsewhere the press is refused; the page then re-reads
 *   and shows the current state. It never repeats the press.
 * - One press at a time. A second press while a write is in flight is ignored.
 * - Every write goes through a service in data/local/presentations. Nothing
 *   here, or in any screen, calls the store's write methods directly.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../../data/context';
import { presentationTokenOf } from '../../data/local/presentations';
import { localDateKey } from '../../data/local/provider';
import type { Workspace } from '../../data/local/schema';
import type { WorkspaceStore } from '../../data/local/store';
import type { DateKey, PresentationToken } from '../../presentation/types';
import { STALE_NOTICE, describeFailure, notSavedLine, type FailureKind } from './failure';

export type SaveStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; text: string }
  | { kind: 'failed'; text: string; failure: FailureKind }
  | { kind: 'notice'; text: string };

/** What a press is given: the class as the page showed it, and the time of the press. */
export interface PressContext {
  store: WorkspaceStore;
  classId: string;
  token: PresentationToken;
  now: Date;
  /** The calendar day on this computer at the moment of the press. */
  today: DateKey;
}

export interface PresentationConsole {
  /** True until the class has been read from storage for the first time. */
  loading: boolean;
  /** True when the class is no longer in this browser. */
  missing: boolean;
  workspace: Workspace;
  status: SaveStatus;
  /** Goes up each time the status line changes, so two identical messages in a row are still two messages. */
  statusCount: number;
  busy: boolean;
  today: DateKey;
  /** True when the calendar day changed while the page was open. */
  dayChanged: boolean;
  /**
   * Run one write. Resolves true only if storage accepted it. `work` returns
   * the class as storage left it, or nothing if the page should re-read.
   */
  press(work: (ctx: PressContext) => Promise<Workspace | void>, saved?: string): Promise<boolean>;
}

const sameToken = (a: PresentationToken, b: PresentationToken): boolean => a.epoch === b.epoch && a.rev === b.rev;

export function useConsole(initial: Workspace, flash: string | null): PresentationConsole {
  const { store, refresh } = useData();
  const classId = initial.id;
  const [workspace, setWorkspace] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [line, setLine] = useState<{ status: SaveStatus; count: number }>({ status: flash ? { kind: 'saved', text: flash } : { kind: 'idle' }, count: 0 });
  const setStatus = useCallback((status: SaveStatus) => setLine((was) => ({ status, count: was.count + 1 })), []);
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState<DateKey>(() => localDateKey(new Date()));
  const [openedOn] = useState(today);
  const inFlight = useRef(false);
  /** The class as last read or written by this page, for noticing a change made elsewhere. */
  const shown = useRef(initial);

  /** Read the class from storage and show it. Returns false if it is gone. */
  const read = useCallback(
    async (announce: boolean): Promise<boolean> => {
      const found = await store.getWorkspace(classId);
      if (!found) {
        setMissing(true);
        return false;
      }
      const changed = !sameToken(presentationTokenOf(shown.current), presentationTokenOf(found));
      shown.current = found;
      setWorkspace(found);
      setMissing(false);
      if (announce && changed) setStatus({ kind: 'notice', text: STALE_NOTICE });
      return true;
    },
    [store, classId, setStatus]
  );

  // The class list the rest of the app holds can be older than storage. Read before anything can be pressed.
  useEffect(() => {
    let cancelled = false;
    read(false)
      .catch((err: unknown) => {
        if (!cancelled) setStatus({ kind: 'failed', text: `This class could not be read from browser storage. ${describeFailure(err).reason}`, failure: 'storage' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [read, setStatus]);

  // Coming back to this tab: show what storage holds now, and say so if another tab changed it.
  useEffect(() => {
    const check = () => {
      setToday(localDateKey(new Date()));
      if (document.visibilityState === 'hidden' || inFlight.current) return;
      read(true).catch(() => undefined);
    };
    const timer = window.setInterval(() => setToday(localDateKey(new Date())), 30000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [read]);

  // The token comes from the class this render is showing, so a press always describes what was on screen.
  const token = useMemo(() => presentationTokenOf(workspace), [workspace]);
  const press = useCallback(
    async (work: (ctx: PressContext) => Promise<Workspace | void>, saved = 'Saved.'): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      setStatus({ kind: 'saving' });
      try {
        const now = new Date();
        const day = localDateKey(now);
        setToday(day);
        const result = await work({ store, classId, token, now, today: day });
        if (result) {
          shown.current = result;
          setWorkspace(result);
        } else {
          await read(false);
        }
        // Only now, with the write accepted by storage.
        setStatus({ kind: 'saved', text: saved });
        // Let the rest of the app (the class list, the storage line) catch up.
        await refresh().catch(() => undefined);
        return true;
      } catch (err) {
        const failure = describeFailure(err);
        // Show what storage actually holds. The press is not repeated.
        await read(false).catch(() => undefined);
        setStatus({ kind: 'failed', text: notSavedLine(failure), failure: failure.kind });
        return false;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [store, classId, token, read, refresh, setStatus]
  );

  return { loading, missing, workspace, status: line.status, statusCount: line.count, busy, today, dayChanged: today !== openedOn, press };
}
