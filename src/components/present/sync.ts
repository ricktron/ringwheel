/**
 * How the student display learns that it should look again.
 *
 * A notice carries no data. It only says "look again", and the display then
 * reads browser storage, which is the one source of truth. A notice that is
 * missed, delayed or forged therefore cannot put anything on the projector
 * that storage does not hold: at worst the display looks again for nothing.
 *
 * Three triggers, because any one can fail:
 * - a same-origin BroadcastChannel notice, posted after every saved press;
 * - the display window regaining focus or becoming visible;
 * - a slow timer, as the fallback.
 *
 * Nothing here makes a network request. BroadcastChannel stays inside this
 * browser, on this site.
 */

export const SYNC_CHANNEL = 'ringwheel-presentations';
/** The whole content of every notice. */
export const SYNC_NOTICE = 'changed';
/** The fallback: how often the display reads storage again even if it hears nothing. */
export const DISPLAY_REFRESH_MS = 3000;

/** Tell any open display that presentation data may have changed. Never throws. */
export function noticeChanged(): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SYNC_CHANNEL);
    channel.postMessage(SYNC_NOTICE);
    channel.close();
  } catch {
    // The display still has its focus and timer triggers.
  }
}

/**
 * Call `lookAgain` whenever there may be something new to read. Returns a
 * function that stops listening. The notice's content is ignored on purpose.
 */
export function listenForChanges(lookAgain: () => void, intervalMs: number = DISPLAY_REFRESH_MS): () => void {
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(SYNC_CHANNEL);
      channel.onmessage = () => lookAgain();
    }
  } catch {
    channel = null;
  }
  const onVisible = () => {
    if (document.visibilityState !== 'hidden') lookAgain();
  };
  window.addEventListener('focus', lookAgain);
  document.addEventListener('visibilitychange', onVisible);
  const timer = window.setInterval(lookAgain, Math.max(500, intervalMs));
  return () => {
    channel?.close();
    window.removeEventListener('focus', lookAgain);
    document.removeEventListener('visibilitychange', onVisible);
    window.clearInterval(timer);
  };
}

/** The address of the student display for one draw. Ids only: never a name or a title. */
export function displayAddress(classId: string, drawId: string): string {
  const query = new URLSearchParams({ class: classId, draw: drawId });
  return `/present/display?${query.toString()}`;
}
