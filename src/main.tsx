import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __LESSCAD_BOOT_OK__?: () => void;
    __LESSCAD_BOOT_STAGE__?: string;
  }
}

interface BoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Error inesperado al renderizar LessCAD.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    try {
      localStorage.setItem(
        'lesscad:boot-failures',
        JSON.stringify({
          at: Date.now(),
          stage: 'react_error_boundary',
          errors: [error.message, info.componentStack?.slice(0, 200) ?? ''],
        })
      );
    } catch {
      // Ignore
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            background: '#F1F4F8',
            color: '#0B0F19',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 440,
              width: '100%',
              background: '#FFFFFF',
              border: '1px solid #CBD5E1',
              borderRadius: 18,
              padding: 22,
              boxShadow: '0 16px 40px rgba(15,23,42,0.08)',
            }}
          >
            <h1 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 8px' }}>
              Modo de Recuperación de LessCAD
            </h1>
            <p style={{ fontSize: 12, color: '#475569', margin: '0 0 14px', lineHeight: 1.5 }}>
              Se produjo un error en el módulo visual ({this.state.message}). Puedes seguir
              trabajando y calcar tus láminas en el Modo Recuperación ligero.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <a
                href="/recovery.html"
                style={{
                  background: '#1D4ED8',
                  color: '#FFFFFF',
                  padding: '9px 14px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                Abrir Modo Recuperación (Lite)
              </a>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('lesscad:boot-failures');
                  } catch {
                    // Ignore
                  }
                  window.location.reload();
                }}
                style={{
                  background: '#FFFFFF',
                  color: '#0B0F19',
                  border: '1px solid #CBD5E1',
                  padding: '9px 14px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Reintentar
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

window.__LESSCAD_BOOT_STAGE__ = 'mounting_react';
createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
window.__LESSCAD_BOOT_OK__?.();
