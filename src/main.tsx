import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const isAndroidWebView =
  typeof navigator !== 'undefined' && /(?:; wv\)|RaniAIWebView)/i.test(navigator.userAgent);

if (!isAndroidWebView) {
  try {
    registerSW({ immediate: true });
  } catch {
    // Ignore SW registration failures in restricted environments
  }
}

class RootErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[RANI RootErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-slate-100 p-6 text-center gap-4">
          <h1 className="text-lg font-bold">RANI AI لوڈ ہونے میں مسئلہ آیا</h1>
          <p className="text-xs text-slate-400 max-w-sm break-words">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium"
          >
            دوبارہ کوشش کریں (Reload)
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>,
);
