import React from 'react';
import { forceClearCacheAndReload, isChunkLoadError, triggerAutoChunkRecoveryReload } from '../utils/lazyWithRetry';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  autoUpdating: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '', autoUpdating: false };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const rawMsg =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Unexpected application error';
    return {
      hasError: true,
      errorMessage: String(rawMsg || '').slice(0, 220),
      autoUpdating: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: unknown) {
    console.error('Application runtime error:', error);
    if (isChunkLoadError(error)) {
      void triggerAutoChunkRecoveryReload().then((didReload) => {
        if (!didReload) {
          this.setState({ autoUpdating: false });
        }
      });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-4 shadow-sm">
            <h1 className="text-lg font-extrabold">
              {this.state.autoUpdating ? 'Updating to Latest Version...' : 'Something went wrong'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {this.state.autoUpdating
                ? 'A newer version of the app was deployed. Refreshing safely — your store data is untouched.'
                : 'An unexpected error occurred. Reload the page to continue working safely — your store data is untouched.'}
            </p>
            {!this.state.autoUpdating && this.state.errorMessage && (
              <div className="rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-2 text-[11px] font-mono text-slate-600 dark:text-slate-300 break-words text-left">
                {this.state.errorMessage}
              </div>
            )}
            <button
              type="button"
              onClick={() => void forceClearCacheAndReload()}
              className="h-10 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
