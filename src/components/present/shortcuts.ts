/**
 * Keyboard shortcuts for the Run view.
 *
 * Off on every page load. The teacher turns them on with a visible switch,
 * and the setting is not remembered: a stray key must never reveal a name
 * to the room because of a choice made in an earlier lesson.
 */

export type ShortcutAction = 'reveal' | 'done' | 'on_deck' | 'undo';

export const SHORTCUTS: { key: string; action: ShortcutAction; label: string }[] = [
  { key: 'N', action: 'reveal', label: 'Reveal next presenter' },
  { key: 'D', action: 'done', label: 'Done' },
  { key: 'O', action: 'on_deck', label: 'Show next on deck' },
  { key: 'U', action: 'undo', label: 'Undo' },
];

/** True when the key belongs to something the teacher is typing in or answering. */
export function busyElsewhere(target: EventTarget | null, doc: Document): boolean {
  if (doc.querySelector('dialog[open]')) return true;
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], dialog, [role="dialog"]')) return true;
  return target instanceof HTMLElement && target.isContentEditable;
}

/** The action a key press asks for, or null. Held-down keys and keys with modifiers never count. */
export function shortcutFor(event: KeyboardEvent, doc: Document): ShortcutAction | null {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return null;
  if (busyElsewhere(event.target, doc)) return null;
  const key = event.key.toUpperCase();
  return SHORTCUTS.find((shortcut) => shortcut.key === key)?.action ?? null;
}
