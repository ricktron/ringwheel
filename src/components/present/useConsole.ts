/**
 * The Presentations page's connection to browser storage.
 *
 * It holds the class exactly as storage last returned it, and it is the one
 * place a press is turned into a write. The rules it keeps:
 *
 * - "Saved." is shown only after storage has accepted the write, and "NOT
 *   SAVED" only when it did not. If the write was accepted and the page then
 *   cannot read the class back, the write is still reported as saved: the
 *   page says it could not read, and locks until it has.
 * - Nothing can be pressed against a class this page has not read from
 *   storage. That covers the first read as the page opens and any later one.
 *   `press` enforces it itself, whatever the screens have switched off: a
 *   dialog that was already open when a read failed cannot get a write through.
 * - A press carries the token of the class as this page was showing it. If
 *   the class changed elsewhere the press is refused; the page then re-reads
 *   and shows the current state. It never repeats the press.
 * - One press at a time. A second press while a write is in flight is ignored,
 *   and the controls stay off for a moment after each press. A button often
 *   re-arms with a different action (Undo names the next thing to undo), and
 *   the second click of a double-click must not land on it.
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
import { noticeChanged } from './sync';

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
  /**
   * Set when the last attempt to read the class from storage failed, with the
   * reason. What the page shows is then not known to be what storage holds,
   * so nothing may be pressed until a read succeeds.
   */
  unread: string | null;
  /** False until the class has been read from storage at least once. Nothing of it should be shown before then. */
  everRead: boolean;
  /** Read the class from storage again. */
  reload(): Promise<void>;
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
  press(work: (ctx: PressContext) => Promise<Workspace | void>, saved?: string | (() => string)): Promise<boolean>;
  /** Goes up each time the class is read from storage or written, so a panel that depends on other classes can look again. */
  reads: number;
}

const sameToken = (a: PresentationToken, b: PresentationToken): boolean => a.epoch === b.epoch && a.rev === b.rev;

/** What a press is told when the class on screen has not been read from storage. Nothing was sent to storage. */
export const UNREAD_REFUSAL =
  'NOT SAVED. Nothing was changed. This class could not be read from browser storage, so nothing can be changed until it has been read again.';
export const NEVER_READ_REFUSAL = 'NOT SAVED. Nothing was changed. This class has not been read from browser storage yet.';

/** Added to "Saved." when the write was accepted but the class could not be read back afterwards. */
export const SAVED_BUT_UNREAD = 'The page could not read this class back from browser storage afterwards, so what is shown below may be out of date.';

/**
 * How long the controls stay off after a press starts. Longer than a
 * double-click, so its second click cannot press whatever the button became.
 */
export const PRESS_SETTLE_MS = 500;

/** How a read of the class ended. A read never throws: a failure is an answer the page has to act on. */
type ReadOutcome = 'shown' | 'missing' | 'failed';

export function useConsole(initial: Workspace, flash: string | null): PresentationConsole {
  const { store, refresh } = useData();
  const classId = initial.id;
  const [workspace, setWorkspace] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [unread, setUnread] = useState<string | null>(null);
  const [everRead, setEverRead] = useState(false);
  const [reads, setReads] = useState(0);
  const [line, setLine] = useState<{ status: SaveStatus; count: number }>({ status: flash ? { kind: 'saved', text: flash } : { kind: 'idle' }, count: 0 });
  const setStatus = useCallback((status: SaveStatus) => setLine((was) => ({ status, count: was.count + 1 })), []);
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState<DateKey>(() => localDateKey(new Date()));
  const [openedOn] = useState(today);
  /** True from a press until the controls come back. Guards against a second press. */
  const inFlight = useRef(false);
  /** True only while a press is actually writing or reading. A re-read on coming back to the tab waits for this, not for the controls. */
  const writing = useRef(false);
  /** The class as last read or written by this page, for noticing a change made elsewhere. */
  const shown = useRef(initial);
  /**
   * Whether the class on screen is known to be what storage holds. Kept beside the state of the
   * same name so `press` can check it at the moment of the press, not as of the last render.
   */
  const verified = useRef<'never' | 'unread' | 'read'>('never');

  /**
   * Read the class from storage and show it. Never throws. If storage cannot
   * be read, the page is marked as unread, which locks it, and says why.
   */
  const read = useCallback(
    async (announce: boolean): Promise<ReadOutcome> => {
      let found: Workspace | null;
      try {
        found = await store.getWorkspace(classId);
      } catch (err) {
        // A class that was never read stays "never read": there is still nothing verified to show.
        if (verified.current === 'read') verified.current = 'unread';
        setUnread(err instanceof Error && err.message ? err.message : 'no reason was given');
        return 'failed';
      }
      verified.current = 'read';
      setUnread(null);
      setEverRead(true);
      setReads((n) => n + 1);
      if (!found) {
        setMissing(true);
        return 'missing';
      }
      const changed = !sameToken(presentationTokenOf(shown.current), presentationTokenOf(found));
      shown.current = found;
      setWorkspace(found);
      setMissing(false);
      if (announce && changed) setStatus({ kind: 'notice', text: STALE_NOTICE });
      return 'shown';
    },
    [store, classId, setStatus]
  );

  // The class list the rest of the app holds can be older than storage. Read before anything can be shown or pressed.
  useEffect(() => {
    let cancelled = false;
    read(false).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [read]);

  // Coming back to this tab: show what storage holds now, and say so if another tab changed it.
  useEffect(() => {
    const check = () => {
      setToday(localDateKey(new Date()));
      if (document.visibilityState === 'hidden' || writing.current) return;
      void read(true);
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
    async (work: (ctx: PressContext) => Promise<Workspace | void>, saved: string | (() => string) = 'Saved.'): Promise<boolean> => {
      if (inFlight.current) return false;
      // The last line of defence for the unread rule. Nothing is sent to storage, and the page says why.
      if (verified.current !== 'read') {
        setStatus({ kind: 'failed', text: verified.current === 'never' ? NEVER_READ_REFUSAL : UNREAD_REFUSAL, failure: 'storage' });
        return false;
      }
      inFlight.current = true;
      writing.current = true;
      setBusy(true);
      setStatus({ kind: 'saving' });
      const settled = new Promise<void>((resolve) => window.setTimeout(resolve, PRESS_SETTLE_MS));
      try {
        const now = new Date();
        const day = localDateKey(now);
        setToday(day);
        let result: Workspace | void;
        try {
          // The write, and nothing else. Only a failure in here means "not saved".
          result = await work({ store, classId, token, now, today: day });
        } catch (err) {
          const failure = describeFailure(err);
          // Show what storage actually holds. The press is not repeated.
          await read(false);
          setStatus({ kind: 'failed', text: notSavedLine(failure), failure: failure.kind });
          return false;
        }
        // Storage accepted the write. From here on it is saved, whatever the page manages to read back.
        let outcome: ReadOutcome = 'shown';
        if (result) {
          shown.current = result;
          verified.current = 'read';
          setWorkspace(result);
          setUnread(null);
          setEverRead(true);
          setReads((n) => n + 1);
        } else {
          outcome = await read(false);
        }
        const said = typeof saved === 'function' ? saved() : saved;
        setStatus({ kind: 'saved', text: outcome === 'failed' ? `${said} ${SAVED_BUT_UNREAD}` : said });
        // Tell any open student display to read storage again. The notice carries nothing else.
        noticeChanged();
        // Let the rest of the app (the class list, the storage line) catch up.
        await refresh().catch(() => undefined);
        return true;
      } finally {
        writing.current = false;
        // The caller carries on at once. The controls come back only after a double-click has run out.
        void settled.then(() => {
          inFlight.current = false;
          setBusy(false);
        });
      }
    },
    [store, classId, token, read, refresh, setStatus]
  );

  const reload = useCallback(async () => {
    if (writing.current) return;
    await read(false);
  }, [read]);

  return { loading, missing, unread, everRead, reload, reads, workspace, status: line.status, statusCount: line.count, busy, today, dayChanged: today !== openedOn, press };
}
