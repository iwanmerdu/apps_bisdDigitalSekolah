import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
  durationMs: number;
}

interface ToastContextValue {
  addToast: (toast: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const TOAST_STYLES: Record<
  ToastType,
  { icon: React.ComponentType<{ className?: string }>; iconColor: string; label: string; border: string }
> = {
  success: {
    icon: CheckCircle2,
    iconColor: 'text-emerald-600',
    label: 'Berhasil',
    border: 'border-emerald-200',
  },
  error: {
    icon: AlertCircle,
    iconColor: 'text-red-600',
    label: 'Gagal',
    border: 'border-red-200',
  },
  warning: {
    icon: AlertTriangle,
    iconColor: 'text-amber-600',
    label: 'Perhatian',
    border: 'border-amber-200',
  },
  info: {
    icon: Info,
    iconColor: 'text-blue-800',
    label: 'Informasi',
    border: 'border-blue-200',
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const addToast = useCallback(
    (toast: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const durationMs = toast.durationMs ?? (toast.type === 'error' ? 6000 : 4500);
      const next: ToastItem = {
        id,
        type: toast.type,
        title: toast.title,
        description: toast.description,
        durationMs,
      };
      setToasts((prev) => [...prev.slice(-4), next]);

      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
    },
    [],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      addToast,
      dismissToast,
      success: (title, description) => addToast({ type: 'success', title, description }),
      error: (title, description) => addToast({ type: 'error', title, description }),
      warning: (title, description) => addToast({ type: 'warning', title, description }),
      info: (title, description) => addToast({ type: 'info', title, description }),
    }),
    [addToast, dismissToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Container Toast Global */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 sm:right-6 sm:bottom-6"
      >
        {toasts.map((item) => {
          const style = TOAST_STYLES[item.type];
          const Icon = style.icon;
          return (
            <div
              key={item.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-3 rounded-lg border bg-white p-4 shadow-lg transition-all duration-200 ${style.border}`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconColor}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                {item.description && (
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                aria-label={`Tutup notifikasi ${style.label}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast harus digunakan di dalam ToastProvider.');
  }
  return ctx;
}
