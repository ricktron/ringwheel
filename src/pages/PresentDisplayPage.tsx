import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { displayScreen, message, type DisplayScreen } from '../components/present/displayView';
import { listenForChanges } from '../components/present/sync';
import { NoClassesHereError, openReadOnly, type ReadOnlyStore } from '../data/local/display-reader';
import { continuationStatus } from '../data/local/presentations';
import type { Workspace } from '../data/local/schema';
import { DISPLAY_TEXT } from '../presentation/describe';

/** Long names get smaller type, so the whole name fits the screen. Very long words may still wrap. */
function nameSize(name: string): string {
  if (name.length <= 16) return 'text-[clamp(3.5rem,13vw,16rem)]';
  if (name.length <= 28) return 'text-[clamp(3rem,9vw,11rem)]';
  return 'text-[clamp(2.5rem,6vw,8rem)]';
}

/** How many "continued in a new class" steps the display will follow in one look. */
const MAX_HOPS = 5;

/**
 * The student display: what the projector shows.
 *
 * It runs outside the app's usual data root, on a read-only view of browser
 * storage, so opening it never creates a class, never changes presentation
 * data and never writes anything at all. Everything on it comes from reading
 * storage again; a notice from the console only says when to look.
 *
 * The address holds a class id and a draw id. No name or title is ever put in
 * it, in the tab title, or in the console log.
 */
export const PresentDisplayPage = () => {
  const [params, setParams] = useSearchParams();
  const classId = params.get('class') ?? '';
  const drawId = params.get('draw') ?? '';
  const [screen, setScreen] = useState<DisplayScreen | null>(null);
  const store = useRef<ReadOnlyStore | null>(null);
  const following = useRef(classId);
  const busy = useRef(false);
  const again = useRef(false);

  // The address is the starting point. A continuation found later moves `following` on.
  useEffect(() => {
    following.current = classId;
  }, [classId]);

  const look = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      if (!classId || !drawId) {
        setScreen(message('not_connected'));
        return;
      }
      if (typeof indexedDB === 'undefined') {
        setScreen(message('no_storage'));
        return;
      }
      if (!store.current) {
        try {
          store.current = await openReadOnly(indexedDB, undefined, () => {
            // The database is being deleted or upgraded elsewhere. Let go, and look again now.
            store.current = null;
            setScreen(message('unreadable'));
            void look();
          });
        } catch (err) {
          setScreen(message(err instanceof NoClassesHereError ? 'not_connected' : 'unreadable'));
          return;
        }
      }
      const reader = store.current;
      let id = following.current;
      let workspace: Workspace | null;
      try {
        workspace = await reader.getWorkspace(id);
        // Follow "continued in a new class", if the draw went with it.
        for (let hop = 0; hop < MAX_HOPS && workspace?.presentation?.movedTo; hop++) {
          const status = await continuationStatus(reader, id).catch(() => null);
          if (status?.state !== 'continued') break;
          const next = await reader.getWorkspace(status.destination.id);
          if (!next?.presentation?.draws.some((draw) => draw.id === drawId)) break;
          id = next.id;
          workspace = next;
        }
      } catch {
        // Storage did not answer. Show nothing from before, and open it afresh next time.
        reader.close();
        store.current = null;
        setScreen(message('unreadable'));
        return;
      }
      if (id !== following.current) {
        following.current = id;
        setParams({ class: id, draw: drawId }, { replace: true });
      }
      let next: DisplayScreen;
      try {
        next = displayScreen(workspace, drawId);
      } catch {
        // Whatever went wrong, the old screen must not stay up as if it were current.
        next = message('damaged');
      }
      setScreen(next);
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void look();
      }
    }
  }, [classId, drawId, setParams]);

  useEffect(() => {
    void look();
    const stop = listenForChanges(() => void look());
    return () => {
      stop();
      store.current?.close();
      store.current = null;
    };
  }, [look]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 overflow-hidden p-6 text-center" data-testid="display-page" data-state={screen?.kind === 'show' ? screen.state : (screen?.reason ?? 'loading')}>
      {!screen ? (
        <p className="text-3xl text-ink-dim" role="status">
          {DISPLAY_TEXT.begin}
        </p>
      ) : screen.kind === 'message' ? (
        <p className="max-w-4xl text-[clamp(1.5rem,3.5vw,3rem)] font-semibold text-ink-dim" role="status" data-testid="display-message" data-reason={screen.reason}>
          {screen.text}
        </p>
      ) : (
        <>
          <p className="max-w-[90vw] break-words text-[clamp(1.25rem,3vw,2.75rem)] text-ink-dim" data-testid="display-title">
            {screen.title}
          </p>
          <div aria-live="polite" aria-atomic="true" className="flex w-full max-w-[95vw] flex-col items-center gap-2">
            {screen.presenting ? (
              <>
                <p className="eyebrow text-[clamp(1rem,2vw,1.75rem)]">{DISPLAY_TEXT.presenting}</p>
                <p className={`w-full font-extrabold leading-none text-sun [overflow-wrap:anywhere] ${nameSize(screen.presenting)}`} data-testid="display-name">
                  {screen.presenting}
                </p>
              </>
            ) : (
              <p className="text-[clamp(2.25rem,7vw,7rem)] font-bold leading-tight" data-testid="display-waiting">
                {screen.waiting}
              </p>
            )}
          </div>
          {screen.onDeck && (
            <p className="max-w-[95vw] text-[clamp(1.5rem,4vw,4rem)] [overflow-wrap:anywhere]" data-testid="display-ondeck">
              {DISPLAY_TEXT.onDeck}: <span className="font-bold">{screen.onDeck}</span>
            </p>
          )}
          {screen.progress && (
            <p className="text-[clamp(1.25rem,2.5vw,2.5rem)] text-ink-dim" data-testid="display-progress">
              {screen.progress}
            </p>
          )}
        </>
      )}
    </main>
  );
};
