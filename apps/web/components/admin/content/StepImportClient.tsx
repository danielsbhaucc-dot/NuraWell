'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ClipboardCopy, Download, Eye, FileUp, Loader2, Search, Upload, X } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsGlassCardClass, opsInputClass } from '@/components/admin/OpsPanel';
import { Button, buttonClass } from '@/components/ui';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { cn } from '@/lib/cn';
import {
  STEP_IMPORT_JSON_TEMPLATE,
  STEP_IMPORT_MARKDOWN_TEMPLATE,
  detectImportFormat,
  type PlannedLesson,
  type StepImportFormat,
  type StepImportIssue,
  type StepImportPlan,
} from '@/lib/module-api/journey/lib-journey-step-import';
import { StepLessonPreview, type LessonPreviewData } from './StepLessonPreview';

type ApplyResult = { index: number; title: string; action: 'create' | 'update'; id?: string; error?: string };

function issueText(i: StepImportIssue): string {
  const where = [i.lesson ? `שיעור ${i.lesson}` : null, i.line ? `שורה ${i.line}` : null, i.field ?? null]
    .filter(Boolean)
    .join(' · ');
  return where ? `${where}: ${i.message}` : i.message;
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toPreview(l: PlannedLesson): LessonPreviewData {
  return {
    title: l.title,
    stationTitle: l.station?.title ?? null,
    description: typeof l.payload.description === 'string' ? l.payload.description : null,
    durationMinutes: typeof l.payload.duration_minutes === 'number' ? l.payload.duration_minutes : null,
    video: l.preview.video,
    videoTitle: typeof l.payload.video_title === 'string' ? l.payload.video_title : null,
    text: l.preview.text,
    summary: l.preview.summary,
    quiz: l.preview.quiz,
    true_false: l.preview.true_false,
    commitment: l.preview.commitment,
    tasks: l.preview.tasks,
  };
}

export function StepImportClient() {
  const pathname = usePathname() ?? '';
  const opsBase = pathname.startsWith('/ops') ? '/ops' : '';
  const fileRef = useRef<HTMLInputElement>(null);

  const [source, setSource] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [plan, setPlan] = useState<StepImportPlan | null>(null);
  const [checkedSource, setCheckedSource] = useState<string | null>(null);
  const [busy, setBusy] = useState<'check' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [results, setResults] = useState<ApplyResult[] | null>(null);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const format: StepImportFormat = detectImportFormat(source);
  const stale = plan !== null && checkedSource !== source;

  async function call(dryRun: boolean) {
    setBusy(dryRun ? 'check' : 'apply');
    setError(null);
    if (dryRun) setResults(null);
    try {
      const res = await fetch('/api/v1/admin/journey-steps/import', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, format, dryRun }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        plan?: StepImportPlan;
        results?: ApplyResult[];
        error?: string;
      };
      if (json.plan) {
        setPlan(json.plan);
        setCheckedSource(source);
      }
      if (!res.ok && res.status !== 207) {
        setError(json.error ?? (res.status === 413 ? 'הקובץ גדול מדי' : 'הבקשה נכשלה'));
        return;
      }
      if (!dryRun) setResults(json.results ?? []);
    } catch {
      setError('שגיאת רשת. נסו שוב.');
    } finally {
      setBusy(null);
      setConfirmOpen(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      setError('הקובץ גדול מדי (עד 1.5MB). פצלו לכמה קבצים.');
      return;
    }
    setSource(await file.text());
    setFileName(file.name);
    setPlan(null);
    setResults(null);
  }

  async function copyExample() {
    try {
      await navigator.clipboard.writeText(STEP_IMPORT_MARKDOWN_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('לא הצלחנו להעתיק. אפשר להשתמש בכפתור "הדבקת הדוגמה".');
    }
  }

  const previewLesson = plan && previewIndex !== null ? plan.lessons.find((l) => l.index === previewIndex) ?? null : null;
  const okResults = results?.filter((r) => !r.error) ?? [];
  const failedResults = results?.filter((r) => r.error) ?? [];

  return (
    <div className="space-y-5" dir="rtl">
      <OpsPageHeader
        icon={FileUp}
        eyebrow="מרכז התוכן"
        title="ייבוא שיעורים מקובץ"
        tone="emerald"
        description="מדביקים או מעלים קובץ עם הרבה שיעורים, בודקים, ורק אז שומרים. שיעורים חדשים נשמרים כטיוטות ולא מתפרסמים לבד."
      />

      <section className={opsGlassCardClass}>
        <h2 className="mb-2 font-display text-base font-black text-ink">1. מכינים קובץ</h2>
        <p className="mb-3 text-sm leading-relaxed text-ink-soft">
          הכי פשוט: מורידים את התבנית, ממלאים בכל עורך טקסט (גם Word או Google Docs, ושומרים כטקסט), ומעלים. כל שיעור מתחיל ב-
          <span dir="ltr" className="font-mono">## שיעור:</span> ותחנה ב-<span dir="ltr" className="font-mono"># תחנה:</span>. שיעור שכבר קיים (אותו שם
          באותה תחנה) יתעדכן ולא ישוכפל.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" className="text-sm" onClick={() => download('nurawell-lessons-template.md', STEP_IMPORT_MARKDOWN_TEMPLATE, 'text/markdown;charset=utf-8')}>
            <Download className="h-4 w-4" aria-hidden />
            הורדת תבנית (טקסט)
          </Button>
          <Button type="button" variant="secondary" className="text-sm" onClick={() => download('nurawell-lessons-template.json', STEP_IMPORT_JSON_TEMPLATE, 'application/json;charset=utf-8')}>
            <Download className="h-4 w-4" aria-hidden />
            הורדת תבנית JSON
          </Button>
          <Button type="button" variant="secondary" className="text-sm" onClick={() => void copyExample()}>
            <ClipboardCopy className="h-4 w-4" aria-hidden />
            {copied ? 'הועתק' : 'העתקת דוגמה'}
          </Button>
          <Button
            type="button"
            variant="secondary" className="text-sm"
            onClick={() => {
              setSource(STEP_IMPORT_MARKDOWN_TEMPLATE);
              setFileName(null);
              setPlan(null);
              setResults(null);
            }}
          >
            הדבקת הדוגמה לתיבה
          </Button>
        </div>
      </section>

      <section className={opsGlassCardClass}>
        <h2 className="mb-2 font-display text-base font-black text-ink">2. מעלים או מדביקים</h2>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown,.txt,.json,text/plain,application/json,text/markdown"
            className="sr-only"
            aria-label="בחירת קובץ שיעורים"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <Button type="button" variant="secondary" className="text-sm" onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" aria-hidden />
            בחירת קובץ
          </Button>
          {fileName ? <span className="text-sm text-ink-soft">{fileName}</span> : null}
          <span className="ms-auto rounded-full bg-forest-950/5 px-2.5 py-1 text-xs font-semibold text-ink-soft">
            {source.trim() ? (format === 'json' ? 'זוהה: JSON' : 'זוהה: טקסט (Markdown)') : 'עוד לא הוזן תוכן'}
          </span>
        </div>
        <label htmlFor="step-import-source" className="mb-1 block text-sm font-semibold text-ink">
          תוכן הקובץ
        </label>
        <textarea
          id="step-import-source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          rows={14}
          dir="auto"
          spellCheck={false}
          className={cn(opsInputClass, 'font-mono text-[13px] leading-relaxed')}
          placeholder={'# תחנה: שם התחנה\n\n## שיעור: שם השיעור\nוידאו: https://...\n\n### שאלות\n1. שאלה?\n- [ ] תשובה\n- [x] תשובה נכונה'}
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={!source.trim() || busy !== null}
            onClick={() => void call(true)}
            variant="primary" className="text-sm"
          >
            {busy === 'check' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}
            בדיקה ותצוגה מקדימה (בלי לשמור)
          </Button>
        </div>
        {error ? (
          <p role="alert" className="mt-3 rounded-xl border-s-4 border-s-coral-600 bg-surface/85 ring-1 ring-hairline/70 px-3 py-2 text-sm font-semibold text-coral-900">
            {error}
          </p>
        ) : null}
      </section>

      {plan ? (
        <section className={opsGlassCardClass} aria-live="polite">
          <h2 className="mb-3 font-display text-base font-black text-ink">3. בודקים מה ייקרה</h2>
          {stale ? (
            <p className="mb-3 rounded-xl border-s-4 border-s-accent-600 bg-surface/85 ring-1 ring-hairline/70 px-3 py-2 text-sm font-semibold text-accent-950">
              התוכן השתנה מאז הבדיקה. לחצו שוב על &quot;בדיקה&quot; לפני השמירה.
            </p>
          ) : null}
          <div className="mb-4 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-primary-500/15 px-3 py-1 font-bold text-primary-900">{plan.counts.create} שיעורים חדשים</span>
            <span className="rounded-full bg-secondary-500/15 px-3 py-1 font-bold text-secondary-950">{plan.counts.update} עדכונים</span>
            {plan.counts.newStations ? (
              <span className="rounded-full bg-accent-400/20 px-3 py-1 font-bold text-accent-950">{plan.counts.newStations} תחנות חדשות</span>
            ) : null}
            <span className={cn('rounded-full px-3 py-1 font-bold', plan.errors.length ? 'bg-coral-500/15 text-coral-900' : 'bg-forest-950/5 text-ink-soft')}>
              {plan.errors.length} שגיאות
            </span>
          </div>

          {plan.errors.length ? (
            <div className="mb-4 rounded-2xl border-s-4 border-s-coral-600 bg-surface/85 ring-1 ring-hairline/70 p-3">
              <p className="mb-2 flex items-center gap-2 text-sm font-black text-coral-900">
                <AlertTriangle className="h-4 w-4" aria-hidden />
                צריך לתקן את אלה לפני שאפשר לשמור (לא נשמר כלום):
              </p>
              <ul className="list-disc space-y-1 ps-5 text-sm text-coral-950">
                {plan.errors.map((e, i) => (
                  <li key={i}>{issueText(e)}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {plan.warnings.length ? (
            <div className="mb-4 rounded-2xl border-s-4 border-s-accent-600 bg-surface/85 ring-1 ring-hairline/70 p-3">
              <p className="mb-2 text-sm font-black text-accent-950">שימו לב:</p>
              <ul className="list-disc space-y-1 ps-5 text-sm text-accent-950">
                {plan.warnings.map((w, i) => (
                  <li key={i}>{issueText(w)}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {plan.lessons.length ? (
            <ul className="space-y-2">
              {plan.lessons.map((l) => (
                <li key={l.index} className="flex flex-wrap items-center gap-3 rounded-2xl border border-hairline bg-background-card/50 px-3 py-2.5">
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2.5 py-1 text-xs font-bold',
                      l.action === 'create' ? 'bg-primary-500/15 text-primary-900' : 'bg-secondary-500/15 text-secondary-950',
                    )}
                  >
                    {l.action === 'create' ? 'חדש (טיוטה)' : l.was_published ? 'עדכון (מפורסם)' : 'עדכון'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-ink">
                      {l.step_number ? `${l.step_number}. ` : ''}
                      {l.title}
                    </span>
                    <span className="block truncate text-xs text-ink-soft">
                      {l.station ? `${l.station.kind === 'new' ? 'תחנה חדשה: ' : ''}${l.station.title}` : 'בלי תחנה'}
                      {l.parts.length ? ` · ${l.parts.join(', ')}` : ''}
                    </span>
                  </span>
                  <Button type="button" variant="secondary" className="text-sm" onClick={() => setPreviewIndex(l.index)}>
                    <Eye className="h-3.5 w-3.5" aria-hidden />
                    תצוגה מקדימה
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={!plan.ok || stale || busy !== null || results !== null}
              onClick={() => setConfirmOpen(true)}
              variant="primary" className="text-sm"
            >
              {busy === 'apply' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
              שמירה ({plan.counts.create + plan.counts.update} שיעורים)
            </Button>
            <span className="text-xs text-ink-soft">שיעורים חדשים נשמרים כטיוטה. מפרסמים אחר כך ברשימת השיעורים.</span>
          </div>
        </section>
      ) : null}

      {results ? (
        <section className={opsGlassCardClass} aria-live="polite">
          <h2 className="mb-2 font-display text-base font-black text-ink">נשמר</h2>
          <p className="mb-3 text-sm text-ink">
            {okResults.length} שיעורים נשמרו{failedResults.length ? `, ${failedResults.length} נכשלו` : ''}.
          </p>
          {failedResults.length ? (
            <ul className="mb-3 list-disc ps-5 text-sm text-coral-900">
              {failedResults.map((r) => (
                <li key={r.index}>
                  שיעור {r.index} ({r.title}): {r.error}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mb-3 text-xs text-ink-soft">
            הקראה קולית לשאלות נוצרת כשפותחים את השיעור בעורך ולוחצים &quot;שמירה&quot;.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href={`${opsBase}/journey/lessons`} className={buttonClass('primary', 'md', 'text-sm')}>
              לרשימת השיעורים ולפרסום
            </Link>
            <Button
              type="button"
              variant="secondary" className="text-sm"
              onClick={() => {
                setSource('');
                setFileName(null);
                setPlan(null);
                setResults(null);
              }}
            >
              ייבוא קובץ נוסף
            </Button>
          </div>
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="לשמור את השיעורים?"
        message={
          plan
            ? `ייווצרו ${plan.counts.create} שיעורים חדשים כטיוטות ויתעדכנו ${plan.counts.update} שיעורים קיימים${plan.counts.newStations ? `, ותיווצרנה ${plan.counts.newStations} תחנות חדשות` : ''}.`
            : ''
        }
        confirmLabel="שמירה"
        tone="info"
        busy={busy === 'apply'}
        onConfirm={() => void call(false)}
        onCancel={() => setConfirmOpen(false)}
      />

      {previewLesson ? (
        <div role="dialog" aria-modal="true" aria-label={`תצוגה מקדימה: ${previewLesson.title}`} className="fixed inset-0 z-55 flex items-end justify-center sm:items-center sm:p-4">
          <button type="button" aria-label="סגירה" onClick={() => setPreviewIndex(null)} className="absolute inset-0 bg-forest-950/40" />
          <div className="relative max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-gc-canvas p-4 shadow-xl sm:rounded-3xl sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink-soft">תצוגה מקדימה: כך המשתמשים יראו את השיעור</p>
              <Button type="button" onClick={() => setPreviewIndex(null)} variant="secondary" className="min-w-11 px-2 text-sm" aria-label="סגירה">
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <StepLessonPreview key={previewLesson.index} lesson={toPreview(previewLesson)} compact />
          </div>
        </div>
      ) : null}
    </div>
  );
}
