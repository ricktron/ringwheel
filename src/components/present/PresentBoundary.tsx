import { Component, type ReactNode } from 'react';

/**
 * A last line of defence for a stored record that cannot be drawn on screen.
 * The page already checks the record and shows it read-only when it does not
 * check out. If a view still fails, this says so plainly instead of leaving a
 * blank page in front of a class. It changes nothing in storage.
 */
export class PresentBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="rounded-xl border-2 border-bad bg-bad/10 p-4" role="alert" data-testid="present-view-failed">
        <p className="font-bold text-bad">This part of the presentation record could not be shown.</p>
        <p className="mt-1">Nothing was changed. The wheel, the roster and the spin history are not affected. To restore the record, use Recovery on the Classes page, or restore a backup file.</p>
      </div>
    );
  }
}
