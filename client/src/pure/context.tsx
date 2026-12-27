import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { PureStage } from './PureStage';

const PureContext = createContext<(() => void) | null>(null);

export function useOpenPure(): () => void {
  const open = useContext(PureContext);
  if (!open) throw new Error('纯享尚未就绪');
  return open;
}

export function PureRoot({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setMounted(false), reduced ? 0 : 340);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'p' && event.key !== 'P') return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, select') || target.isContentEditable)) return;
      event.preventDefault();
      setOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <PureContext.Provider value={() => setOpen(true)}>
      {children}
      {mounted ? <PureStage open={open} onClose={close} /> : null}
    </PureContext.Provider>
  );
}
