'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Layers, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui';

type P = { id: string; name: string };
type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; products: P[]; founder: boolean; selected: string };

const ALL = '*';

/** Product switcher — lists only what the server says this admin may open. RTL, mobile-first, no native dialogs. */
export function ProductSwitcher() {
  const [s, setS] = useState<State>({ status: 'loading' });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const fetchProducts = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/ops/iam/products', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const j = await r.json();
      setS({ status: 'ready', products: j.products ?? [], founder: !!j.founder, selected: j.selected });
    } catch {
      setS({ status: 'error' });
    }
  }, []);
  const load = useCallback(() => {
    setS({ status: 'loading' });
    void fetchProducts();
  }, [fetchProducts]);
  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  const pick = async (id: string) => {
    if (s.status !== 'ready' || id === s.selected) return setOpen(false);
    setBusy(id); setErr(null);
    try {
      const r = await fetch('/api/v1/ops/iam/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product: id }) });
      if (!r.ok) throw new Error();
      window.location.reload();
    } catch {
      setErr('לא הצלחנו להחליף מוצר. נסו שוב.');
      setBusy(null);
    }
  };

  if (s.status === 'loading') {
    return <div className="h-11 w-11 animate-pulse rounded-xl bg-surface/70 ring-1 ring-hairline/60 sm:w-32" aria-label="טוען מוצרים" />;
  }
  if (s.status === 'error') {
    return (
      <Button type="button" variant="danger" size="sm" onClick={load} className="gap-1.5 rounded-full text-xs">
        <RefreshCw size={14} /> שגיאה בטעינת מוצרים
      </Button>
    );
  }
  const items: P[] = s.founder ? [...s.products, { id: ALL, name: 'כל המוצרים' }] : s.products;
  const current = items.find((p) => p.id === s.selected) ?? items[0];
  const single = items.length <= 1;

  return (
    <div ref={ref} className="relative" dir="rtl">
      <button
        type="button"
        disabled={single}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="group inline-flex min-h-11 items-center gap-2 rounded-xl bg-surface/85 p-1.5 text-sm font-bold text-ink shadow-float ring-1 ring-hairline/70 backdrop-blur-md transition-[background-color] duration-200 hover:bg-surface disabled:cursor-default sm:pe-2.5"
        title={current?.name}
        aria-label={`מוצר פעיל: ${current?.name ?? 'אין מוצרים'}`}
      >
        <span className="flex size-8 items-center justify-center rounded-lg bg-linear-to-br from-forest-700 to-forest-900 text-on-dark shadow-btn">
          {current?.id === ALL ? <Layers size={15} /> : <span className="text-xs font-black">{current?.name.slice(0, 1) ?? '?'}</span>}
        </span>
        <span className="hidden max-w-28 truncate sm:inline">{current?.name ?? 'אין מוצרים'}</span>
        {!single && <ChevronDown size={15} className={`hidden text-ink-500 transition sm:block ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <div role="listbox" aria-label="בחירת מוצר" className="absolute inset-e-0 top-12 z-40 w-64 max-w-[85vw] origin-top overflow-hidden rounded-2xl border border-hairline/70 bg-surface-elevated/95 p-1.5 shadow-lift backdrop-blur-xl animate-in fade-in zoom-in-95">
          <p className="flex items-center gap-1.5 px-2.5 pb-1.5 pt-1 text-[11px] font-semibold text-ink-500">
            <ShieldCheck size={13} className="text-primary-800" /> מוצגים רק מוצרים שיש לך הרשאה אליהם
          </p>
          {items.map((p) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={p.id === s.selected}
              onClick={() => pick(p.id)}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-start text-sm font-semibold text-ink-800 hover:bg-surface-sunken active:bg-background-soft"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ink-100 text-xs font-black text-ink-700">
                {p.id === ALL ? <Layers size={14} /> : p.name.slice(0, 1)}
              </span>
              <span className="flex-1 truncate">{p.name}</span>
              {busy === p.id ? <Loader2 size={15} className="animate-spin text-primary-800" /> : p.id === s.selected && <Check size={15} className="text-primary-800" />}
            </button>
          ))}
          {err && <p role="alert" className="m-1 rounded-lg border-s-4 border-s-coral-600 bg-surface/85 ring-1 ring-hairline/70 px-2.5 py-2 text-xs font-semibold text-coral-800">{err}</p>}
        </div>
      )}
    </div>
  );
}
