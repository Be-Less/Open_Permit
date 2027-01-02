import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

export interface ToastInput {
  title: string;
  body?: string;
  tone?: 'success' | 'info' | 'warning';
  /** Where clicking the message takes the user. */
  link?: string | null;
}

const ToastContext = createContext<(toast: ToastInput) => void>(() => undefined);

/** Shows a short message in the corner, e.g. after an action or when a notice arrives. */
export const useToast = () => useContext(ToastContext);

const SHOWN_MS = 6000;
const MAX_SHOWN = 4;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<(ToastInput & { id: number })[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (toast: ToastInput) => {
      const id = nextId.current++;
      setToasts((all) => [...all.slice(1 - MAX_SHOWN), { ...toast, id }]);
      setTimeout(() => dismiss(id), SHOWN_MS);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => {
          const text = (
            <>
              <strong>{t.title}</strong>
              {t.body && <span>{t.body}</span>}
            </>
          );
          return (
            <div key={t.id} className={`toast toast-${t.tone ?? 'success'}`}>
              {t.link ? (
                <Link to={t.link} className="toast-text" onClick={() => dismiss(t.id)}>
                  {text}
                </Link>
              ) : (
                <div className="toast-text">{text}</div>
              )}
              <button className="toast-close" aria-label="Close" onClick={() => dismiss(t.id)}>
                ×
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
