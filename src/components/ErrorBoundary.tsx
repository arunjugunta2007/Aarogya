import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error: Error) {
    console.error('Aarogya ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-white text-[#101114] flex items-center justify-center p-6">
          <div className="max-w-md w-full border border-[#E5E7EB] rounded-2xl p-8 space-y-4">
            <h1 className="text-xl font-bold tracking-tight">Something interrupted this page</h1>
            <p className="text-sm text-[#727780] leading-relaxed">{this.state.message}</p>
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.href = '/';
                }}
                className="rounded-full bg-[#101114] text-white text-sm font-medium px-5 py-2.5 hover:bg-[#2457D6] transition-colors"
              >
                Return Home
              </button>
              <button
                onClick={() => window.location.reload()}
                className="rounded-full border border-[#E5E7EB] text-[#101114] text-sm font-medium px-5 py-2.5 hover:bg-[#F6F7F9] transition-colors"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
