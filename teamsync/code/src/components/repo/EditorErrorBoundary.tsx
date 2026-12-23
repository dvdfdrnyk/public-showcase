'use client';

import React, { Component, type ReactNode, type ErrorInfo } from 'react';

/**
 * Phase 15 Plan 15-08 T08-3 — React class-component error boundary for the
 * CodeMirror editor surface (D-14).
 *
 * Why class component: React 18 still does NOT support functional error
 * boundaries. `componentDidCatch` + `getDerivedStateFromError` are class-only
 * lifecycle methods.
 *
 * Usage:
 *   <EditorErrorBoundary>
 *     <CodeFileEditor ... />
 *   </EditorErrorBoundary>
 *
 * On editor crash:
 *   - Logs error + componentStack to console (→ CloudWatch via OBS-01)
 *   - Shows fallback UI with "Reload page" button
 *   - Does NOT take down the parent project page (other components still render)
 *
 * The CodeFileEditor consumer integration (T08-4) is DEFERRED to the
 * Phase 12-04 worktree per lane discipline (`code/src/components/editor/**`
 * is lane-locked). When that worktree lands, the consumer should wrap the
 * editor with `<EditorErrorBoundary>`. The component itself ships here so the
 * downstream worktree can simply import + wrap without additional work.
 */

interface State {
  hasError: boolean;
}

interface Props {
  children: ReactNode;
  /** Optional fallback override. Defaults to a "Reload to recover" panel. */
  fallback?: ReactNode;
}

export class EditorErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _errorInfo: ErrorInfo): void {
    // A breadcrumb only: the crash's message and stack are never written to
    // the browser (David, 2026-12-21).
    console.error('[EditorErrorBoundary] the editor crashed');
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return <>{this.props.fallback}</>;
      return (
        <div
          role="alert"
          style={{
            padding: '1rem',
            border: '1px solid #cc0000',
            background: '#fff4e5',
            margin: '1rem 0',
          }}
        >
          <p style={{ marginTop: 0 }}>
            <strong>Editor crashed; reload to recover.</strong>
          </p>

          <button
            onClick={() => window.location.reload()}
            style={{ padding: '0.5rem 1rem', cursor: 'pointer' }}
          >
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default EditorErrorBoundary;
