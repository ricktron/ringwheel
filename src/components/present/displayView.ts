/**
 * What the student display shows, worked out from what storage holds.
 *
 * Pure. The display re-reads storage and calls this each time; nothing it
 * shows comes from anywhere else. It names a presenter only if the stored
 * record checks out AND that presenter has been revealed. A record that does
 * not check out shows no name at all.
 */
import { DISPLAY_TEXT, displayProgress } from '../../presentation/describe';
import { publicView } from '../../presentation/public-view';
import type { PresentationDraw } from '../../presentation/types';
import { validatePresentation } from '../../presentation/validate';
import type { Workspace } from '../../data/local/schema';

export type DisplayScreen =
  | { kind: 'message'; reason: 'not_connected' | 'no_storage' | 'unreadable' | 'damaged'; text: string }
  | {
      kind: 'show';
      title: string;
      state: 'not_started' | 'presenting' | 'between' | 'finished' | 'paused';
      /** A revealed name, or null. */
      presenting: string | null;
      onDeck: string | null;
      /** The large line when nobody is presenting. */
      waiting: string | null;
      progress: string;
    };

export const message = (reason: Extract<DisplayScreen, { kind: 'message' }>['reason']): DisplayScreen => ({
  kind: 'message',
  reason,
  text: DISPLAY_TEXT[reason === 'not_connected' ? 'notConnected' : reason === 'no_storage' ? 'noStorage' : reason],
});

/** The name of an entry, only if the class has been shown it. */
function revealed(draw: PresentationDraw, status: 'presenting' | 'on_deck', roster: Workspace['students']): string | null {
  const index = draw.entries.findIndex((entry) => entry.status === status);
  if (index < 0) return null;
  const entry = draw.entries[index];
  if (entry.revealedAt === null) return null;
  return roster.find((student) => student.id === entry.studentId)?.name ?? entry.nameAtDraw;
}

/** The roster as stored, only if every student in it has a text id and a text name. */
function rosterOf(workspace: Workspace): Workspace['students'] | null {
  const students: unknown = workspace.students;
  if (!Array.isArray(students)) return null;
  const ok = students.every((student) => typeof student === 'object' && student !== null && typeof student.id === 'string' && typeof student.name === 'string');
  return ok ? (students as Workspace['students']) : null;
}

export function displayScreen(workspace: Workspace | null, drawId: string): DisplayScreen {
  if (!workspace || !workspace.presentation) return message('not_connected');
  const checked = validatePresentation(workspace.presentation);
  // The names on screen come from the roster too, so a roster that is not readable is damage as well.
  const students = rosterOf(workspace);
  if (!checked.ok || !students) return message('damaged');
  const draw = checked.value.draws.find((candidate) => candidate.id === drawId);
  if (!draw) return message('not_connected');

  const base = { kind: 'show' as const, title: draw.title, presenting: null, onDeck: null };
  if (draw.status === 'draft' || !draw.order) return { ...base, state: 'not_started', waiting: DISPLAY_TEXT.begin, progress: '' };
  if (draw.status === 'archived') return { ...base, state: 'paused', waiting: DISPLAY_TEXT.paused, progress: '' };

  const view = publicView(draw, students);
  // Belt and braces: publicView names only presenting and on-deck entries, which replay marks as revealed.
  // The display checks it again here, so no state it is handed can put an unrevealed name on screen.
  const presenting = revealed(draw, 'presenting', students);
  const onDeck = revealed(draw, 'on_deck', students);
  const state = view.state === 'presenting' && !presenting ? 'between' : view.state;
  const waiting = state === 'presenting' ? null : state === 'finished' ? DISPLAY_TEXT.finished : state === 'between' ? DISPLAY_TEXT.between : DISPLAY_TEXT.begin;
  return { ...base, state, presenting: state === 'presenting' ? presenting : null, onDeck, waiting, progress: displayProgress(view.done, view.total, state === 'presenting') };
}
