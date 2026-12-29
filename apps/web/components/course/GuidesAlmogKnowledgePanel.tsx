'use client';

import { useState } from 'react';
import { BookOpen, ChevronDown, Database } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface GuideKnowledgeEntry {
  courseId: string;
  title: string;
  chapterCount: number;
  chunkCount: number;
  indexed: boolean;
}

interface GuidesAlmogKnowledgePanelProps {
  entries: GuideKnowledgeEntry[];
}

export function GuidesAlmogKnowledgePanel({ entries }: GuidesAlmogKnowledgePanelProps) {
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;

  const indexed = entries.filter((e) => e.indexed);
  const allIndexed = indexed.length === entries.length;

  return (
    <div
      className="crystal-surface rounded-[22px] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 p-4 text-start"
        dir="rtl"
      >
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={{ background: 'var(--brand-fill)' }}
        >
          <Database className="h-5 w-5 text-on-dark" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-black text-primary-950">מה אלמוג יודע על המדריכים שלך</p>
          <p className="text-xs text-ink-soft mt-0.5">
            {allIndexed
              ? entries.length === 1
                ? 'אלמוג מכיר את המדריך: תוכן מלא, פרקים ומשימות'
                : `אלמוג מכיר את כל ${entries.length} המדריכים: תוכן מלא, פרקים ומשימות`
              : `אלמוג מכיר ${indexed.length} מתוך ${entries.length} מדריכים`}
          </p>
        </div>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-primary-600 transition', open && 'rotate-180')}
        />
      </button>

      {open ? (
        <div className="border-t border-primary-100/80 px-3.5 pb-3.5 pt-2 space-y-2" dir="rtl">
          {entries.map((entry) => (
            <div
              key={entry.courseId}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm"
              style={{
                background: entry.indexed ? 'rgba(246,242,233,0.72)' : 'rgba(246,242,233,0.5)',
                border: `1px solid ${entry.indexed ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.3)'}`,
              }}
            >
              <BookOpen className="h-4 w-4 shrink-0 text-primary-600" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-primary-950 truncate">{entry.title}</p>
                <p className="text-xs text-ink-soft">
                  {entry.chapterCount} פרקים
                  {entry.indexed ? ` · ${entry.chunkCount} קטעי ידע` : ' · אלמוג עוד לא מכיר'}
                </p>
              </div>
              <span
                className="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold"
                style={{
                  background: entry.indexed ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.2)',
                  color: entry.indexed ? '#047857' : '#b45309',
                }}
              >
                {entry.indexed ? 'מוכן' : 'חסר'}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
