import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { getFriendlyErrorMessage, parseStructuredFirestoreError } from '../firebase/errors';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const structured = parseStructuredFirestoreError(this.state.error);
    const friendly = getFriendlyErrorMessage(this.state.error);

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-900">
                Ocurrió un problema inesperado
              </h1>
              <p className="mt-1 text-sm text-slate-600">{friendly}</p>
            </div>
          </div>

          {structured && (
            <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 font-mono break-all">
              <div>Operación: {structured.operationType}</div>
              {structured.path && <div>Ruta: {structured.path}</div>}
              <div>Usuario: {structured.authInfo.userId || 'sin sesión'}</div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Recargar aplicación
            </button>
          </div>
        </div>
      </div>
    );
  }
}
