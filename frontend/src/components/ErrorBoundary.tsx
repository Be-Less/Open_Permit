import { Component, type ReactNode } from 'react';
import { Icon } from './Icon';

/**
 * Catches a crash in one page so people see a friendly message with a way
 * out, instead of a blank screen. `resetKey` (the current path) clears it
 * when they navigate elsewhere.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean; key: string }> {
  state = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { failed: boolean; key: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }

  componentDidCatch(error: unknown) {
    console.error('Page crashed:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="card page-message">
        <span className="page-message-icon">
          <Icon name="alert" size={40} />
        </span>
        <h1>Something went wrong on this page</h1>
        <p className="muted">Your work is saved. Try loading the page again; if it keeps happening, contact support.</p>
        <div className="row">
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload the page
          </button>
          <a href="/" className="btn btn-ghost">
            Go to the home page
          </a>
        </div>
      </section>
    );
  }
}
