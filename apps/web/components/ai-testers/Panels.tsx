'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tRule, tTabs } from './styles';

export type Panel = { id: string; label: string; icon?: ReactNode; count?: number; column: 0 | 1; node: ReactNode };

/**
 * Phone: a sticky tab bar, one panel at a time (no long scroll). Desktop: every panel, in two independent columns,
 * so a tall block never leaves a gap above its neighbor.
 */
export function ResponsivePanels({ panels, initial, label }: { panels: Panel[]; initial: string; label: string }) {
  const [active, setActive] = useState(initial);
  const col = (c: 0 | 1) =>
    panels
      .filter((p) => p.column === c)
      .map((p, i) => (
        <div key={p.id} className={cn(active === p.id ? 'block' : 'hidden', 'space-y-6 lg:block')}>
          {i > 0 ? <div aria-hidden className={cn(tRule, 'hidden lg:block')} /> : null}
          <div id={`panel-${p.id}`} role="tabpanel">
            {p.node}
          </div>
        </div>
      ));
  return (
    <div className="space-y-4">
      <div className="sticky top-2 z-20 lg:hidden">
        <div
          role="tablist"
          aria-label={label}
          className={cn(tTabs, 'grid shadow-lg')}
          style={{ gridTemplateColumns: `repeat(${panels.length}, minmax(0, 1fr))` }}
        >
          {panels.map((p) => (
            <Button
              key={p.id}
              size="sm"
              role="tab"
              aria-selected={active === p.id}
              aria-controls={`panel-${p.id}`}
              variant={active === p.id ? 'primary' : 'ghost'}
              className="relative h-auto min-h-14 min-w-0 flex-col gap-0.5 px-1 py-1.5 text-xs"
              onClick={() => setActive(p.id)}
            >
              {p.icon}
              <span className="truncate">{p.label}</span>
              {p.count ? (
                <span className="absolute -top-1 end-1 grid size-5 place-items-center rounded-full bg-accent-400 text-xs font-bold text-forest-950">
                  {p.count}
                </span>
              ) : null}
            </Button>
          ))}
        </div>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">{col(0)}</div>
        <div className="space-y-6">{col(1)}</div>
      </div>
    </div>
  );
}
