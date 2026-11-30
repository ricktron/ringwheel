import type { DateKey, Meeting, PresentationDraw, Timing } from '../../presentation/types';
import type { PresentationConsole } from './useConsole';

export type PresentView = 'home' | 'students' | 'setup' | 'run' | 'schedule' | 'people' | 'record';

/** Where a link inside the Presentations page goes. Ids only: never a name or a title. */
export interface Destination {
  draw?: string | null;
  view?: PresentView;
}

export interface ViewProps {
  desk: PresentationConsole;
  /** True when nothing in this class's presentations may be changed right now. */
  locked: boolean;
  go(to: Destination): void;
}

export interface DrawViewProps extends ViewProps {
  draw: PresentationDraw;
}

/** One change to a schedule, as the teacher asked for it. */
export type ScheduleChange =
  | { kind: 'timing'; timing: Timing }
  | { kind: 'meeting'; meeting: Meeting }
  | { kind: 'meetings'; meetings: Meeting[] }
  | { kind: 'remove'; date: DateKey };
