import React from 'react';

export interface EditorErrorBoundaryProps {
  children: React.ReactNode;
  onError?: (error: Error, info: React.ErrorInfo) => void;
  fallbackTitle?: string;
}

interface EditorErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates unexpected editor render errors so the surrounding Note page remains
 * mounted, dirty drafts can be staged, and the user can retry mounting the editor.
 */
export class EditorErrorBoundary extends React.Component<
  EditorErrorBoundaryProps,
  EditorErrorBoundaryState
> {
  state: EditorErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): EditorErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected editor error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-foreground"
        >
          <p className="font-semibold">
            {this.props.fallbackTitle ?? 'Editor encountered a rendering error'}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Your latest draft has been preserved locally. {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-3 inline-flex items-center rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            Retry editor
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
