import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { PASS_OVER_LABEL, PEEK_MIRROR_WARNING, screenNotice } from '../../presentation/describe';
import type { EligibilityContext } from '../../presentation/eligibility';
import type { PresentationDraw } from '../../presentation/types';
import { peekRows, type RosterStudent } from './view';

/** Peek closes by itself after this long, even if it is still being held. */
export const PEEK_MAX_MS = 10000;

interface PeekProps {
  draw: PresentationDraw;
  roster: RosterStudent[];
  ctx: EligibilityContext;
  disabled: boolean;
}

/**
 * A look at who is coming up, for the teacher only, while the button is held.
 *
 * It shows names the class has not seen, so nothing of it is on the page
 * until the button is pressed, and it goes away when the button is released,
 * when the window loses focus, when the tab is hidden, and after 10 seconds,
 * whichever comes first.
 */
export function Peek({ draw, roster, ctx, disabled }: PeekProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const shown = open && !disabled;

  useEffect(() => {
    if (!shown) return;
    const close = () => setOpen(false);
    const onHidden = () => {
      if (document.visibilityState === 'hidden') close();
    };
    const timer = window.setTimeout(close, PEEK_MAX_MS);
    window.addEventListener('blur', close);
    document.addEventListener('visibilitychange', onHidden);
    // Released anywhere, not only over the button.
    window.addEventListener('pointerup', close);
    window.addEventListener('pointercancel', close);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('blur', close);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pointerup', close);
      window.removeEventListener('pointercancel', close);
    };
  }, [shown]);

  const keyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) setOpen(true);
  };
  const keyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' || event.key === 'Enter') setOpen(false);
  };

  return (
    <div className="flex flex-col items-start" data-testid="peek">
      <button
        ref={button}
        type="button"
        className="btn px-4 py-3 text-lg"
        disabled={disabled}
        aria-pressed={shown}
        aria-describedby="peek-help"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          button.current?.focus();
          setOpen(true);
        }}
        onPointerUp={() => setOpen(false)}
        onPointerLeave={() => setOpen(false)}
        onKeyDown={keyDown}
        onKeyUp={keyUp}
        onBlur={() => setOpen(false)}
        onContextMenu={(event) => event.preventDefault()}
        data-testid="peek-button"
      >
        Peek (hold)
      </button>
      <span id="peek-help" className="mt-1 text-sm text-ink-dim">
        Teacher only. Shows who is coming up while you hold it. {PEEK_MIRROR_WARNING}
      </span>
      {shown && (
        <div className="mt-3 rounded-xl border-2 border-bad bg-panel p-4 text-left" role="dialog" aria-label="Peek: who is coming up" data-testid="peek-panel">
          <p className="font-bold text-bad" data-testid="peek-warning">
            {screenNotice('peek')}
          </p>
          <p className="mt-1 text-sm font-semibold text-bad">{PEEK_MIRROR_WARNING}</p>
          <ol className="mt-3 space-y-1" data-testid="peek-list">
            {peekRows(draw, roster, ctx).map((row, place) => (
              <li key={row.entry} className="text-lg">
                {place + 1}. <span className="font-semibold">{row.name}</span>
                {row.onDeck ? ' (on deck)' : ''}
                {row.passOver ? <span className="text-ink-dim"> (passed over: {PASS_OVER_LABEL[row.passOver]})</span> : null}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-sm text-ink-dim">Closes when you let go, after 10 seconds, or when you leave this window.</p>
        </div>
      )}
    </div>
  );
}
