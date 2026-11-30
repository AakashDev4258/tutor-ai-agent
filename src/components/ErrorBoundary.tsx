import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Tutor AI Agent ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] w-full bg-[#0a0b0f] text-gray-200 flex items-center justify-center p-4 sm:p-6 font-mono">
          <div className="max-w-md w-full bg-[#13131a] border border-purple-500/30 rounded-2xl p-6 space-y-4 shadow-2xl">
            <h1 className="text-base font-bold text-white">Tutor AI Agent</h1>
            <p className="text-xs text-rose-300 leading-relaxed">
              Something went wrong while syncing your session.
            </p>
            <p className="text-[11px] text-gray-400 break-words bg-[#0c0d13] p-3 rounded-lg border border-gray-800">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded-xl purple-glow-btn text-white text-xs font-semibold"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
