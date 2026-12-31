import { Component } from 'react';
import { reportError } from '../api/reportError.js';

/** Shows a way out instead of an empty page when something breaks while drawing. */
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    reportError(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="centre-page">
        <div>
          <h1>This page stopped working</h1>
          <p className="muted">The simulation on the server is not affected. Reload to continue.</p>
          <button type="button" className="primary spaced" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </main>
    );
  }
}
