'use client';

import { OpsArea } from '@/components/admin/OpsArea';
import { hebrewError } from '@/lib/client/hebrew-error';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, Loader2, Plus, Sparkles, Wand2, Database, Eye, Check } from 'lucide-react';
import { sanitizeLessonHtml } from '@/lib/sanitize-lesson-html';
import { cn } from '@/lib/cn';
import { Banner, Button, ErrorState } from '@/components/ui';
import { aiErrorHebrew } from '@/lib/text/ai-hebrew';
import { readNdjson } from '@/lib/text/ndjson';
import type { GeneratedLesson } from '@/lib/module-api/journey/lib-guides-generated-guide';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsGlassCardClass, opsInputClass } from '@/components/admin/OpsPanel';
import { resolveGuideBackgroundUrl } from '@/lib/module-api/journey/lib-guides-resolve-background';
import { GuidesAlmogKnowledgePanel } from '@/lib/module-api/journey/components-course-GuidesAlmogKnowledgePanel';

interface GuideRow {
  id: string;
  title: string;
  description: string | null;
  is_published: boolean;
  is_premium: boolean;
  visibility: string;
  unlock_at: string | null;
  background_image_key: string | null;
  lessons: { id: string; title: string; sort_order: number }[];
  rag?: { id: string; chunk_count: number } | null;
}

type AiPhase =
  | { phase: 'idle' }
  | { phase: 'working'; message: string }
  | { phase: 'questions'; questions: string[] }
  /** courseId is set once the guide row exists, so saving again only adds the lessons that failed */
  | { phase: 'preview'; guide: PreviewGuide; courseId?: string; saving?: boolean; error?: string }
  | { phase: 'done'; guide_id: string | null }
  | { phase: 'error'; message: string; withAnswers: boolean };

type PreviewGuide = {
  title: string;
  description: string;
  lessons: GeneratedLesson[];
};

const NO_RESULT = 'החיבור נקטע לפני שהגיעה תשובה. אפשר לנסות שוב.';

export function GuidesManager() {
  const pathname = usePathname();
  const opsHref = (path: string) => (pathname.startsWith('/ops') ? `/ops${path}` : path);

  const [guides, setGuides] = useState<GuideRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [createError, setCreateError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sourceText, setSourceText] = useState('');
  const [aiPhase, setAiPhase] = useState<AiPhase>({ phase: 'idle' });
  const [clarificationAnswers, setClarificationAnswers] = useState<Record<string, string>>({});
  const [newTitle, setNewTitle] = useState('');
  const [syncingRag, setSyncingRag] = useState(false);
  const [syncRagMessage, setSyncRagMessage] = useState<string | null>(null);

  const loadGuides = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch('/api/v1/admin/guides');
      const data = await res.json();
      if (!res.ok) throw new Error('load failed');
      setGuides(data.guides ?? []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGuides();
  }, [loadGuides]);

  const syncAllRag = async () => {
    setSyncingRag(true);
    setSyncRagMessage(null);
    try {
      const res = await fetch('/api/v1/admin/guides/sync-rag', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'הפעולה נכשלה. אפשר לנסות שוב.');
      setSyncRagMessage(`סונכרנו ${data.synced} מדריכים (${data.total_chunks} קטעי ידע)`);
      await loadGuides();
    } catch (e) {
      setSyncRagMessage(hebrewError(e, 'העדכון נכשל. אפשר לנסות שוב.'));
    } finally {
      setSyncingRag(false);
    }
  };

  /** What a click found missing: the field is marked and gets the focus, instead of a button that looks broken. */
  const [missing, setMissing] = useState<'source' | 'title' | null>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const runAiGenerate = async (withAnswers = false) => {
    if (sourceText.trim().length < 40) {
      setMissing('source');
      sourceRef.current?.focus();
      return;
    }
    setMissing(null);
    setAiPhase({ phase: 'working', message: 'מתחיל…' });
    // only questions / done / error end the run; a stream that just stops is an error, not an endless spinner
    let ended = false;
    const finish = (next: AiPhase) => {
      ended = true;
      setAiPhase(next);
    };
    try {
      const res = await fetch('/api/v1/admin/guides/ai-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceText,
          clarificationAnswers: withAnswers ? clarificationAnswers : undefined,
          save: false,
        }),
      });

      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `השרת לא הצליח לענות (${res.status}). אפשר לנסות שוב.`);
      }

      await readNdjson(res.body, (event) => {
        if (ended) return;
        const evt = event as Record<string, unknown>;
        if (evt.phase === 'questions') {
          finish({ phase: 'questions', questions: (evt.questions as string[]) ?? [] });
        } else if (evt.phase === 'error') {
          finish({ phase: 'error', message: String(evt.message), withAnswers });
        } else if (evt.phase === 'done') {
          const guide = evt.guide as PreviewGuide | undefined;
          if (guide && Array.isArray(guide.lessons)) finish({ phase: 'preview', guide });
          else finish({ phase: 'error', message: 'ה-AI החזיר תשובה לא תקינה. אפשר לנסות שוב.', withAnswers });
        } else if (typeof evt.message === 'string') {
          setAiPhase({ phase: 'working', message: evt.message });
        }
      });
      if (!ended) finish({ phase: 'error', message: NO_RESULT, withAnswers });
    } catch (err) {
      if (!ended) finish({ phase: 'error', message: aiErrorHebrew(err, NO_RESULT), withAnswers });
    }
  };

  const publishPreview = async (guide: PreviewGuide, existingCourseId?: string) => {
    let courseId = existingCourseId;
    setAiPhase({ phase: 'preview', guide, courseId, saving: true });
    try {
      if (!courseId) {
        const courseRes = await fetch('/api/v1/admin/guides', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: guide.title,
            description: guide.description,
            is_published: false,
          }),
        });
        const courseData = (await courseRes.json().catch(() => ({}))) as { guide?: { id?: string }; error?: string };
        if (!courseRes.ok || !courseData.guide?.id) throw new Error(courseData.error);
        courseId = courseData.guide.id;
      }
      const failed: GeneratedLesson[] = [];
      for (const lesson of guide.lessons) {
        const lessonRes = await fetch(`/api/v1/admin/guides/${courseId}/lessons`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: lesson.title,
            description: lesson.description,
            lesson_type: lesson.lesson_type,
            text_content: lesson.text_content,
            duration_minutes: lesson.duration_minutes,
            tasks: lesson.tasks,
            habits: lesson.habits,
            sort_order: lesson.sort_order,
            is_published: true,
          }),
        }).catch(() => null);
        if (!lessonRes?.ok) failed.push(lesson);
      }
      void loadGuides();
      if (failed.length > 0) {
        const saved = guide.lessons.length - failed.length;
        setAiPhase({
          phase: 'preview',
          guide: { ...guide, lessons: failed },
          courseId,
          error: `נשמרו ${saved} מתוך ${guide.lessons.length} פרקים. אלה הפרקים שחסרים, אפשר לנסות לשמור אותם שוב.`,
        });
        return;
      }
      setAiPhase({ phase: 'done', guide_id: courseId });
      setSourceText('');
      setClarificationAnswers({});
    } catch (err) {
      setAiPhase({
        phase: 'preview',
        guide,
        courseId,
        error: aiErrorHebrew(err, 'המדריך לא נשמר. הטיוטה עדיין כאן, אפשר לנסות שוב.'),
      });
    }
  };

  const createEmpty = async () => {
    if (creating) return;
    if (!newTitle.trim()) {
      setMissing('title');
      titleRef.current?.focus();
      return;
    }
    setMissing(null);
    setCreating(true);
    setCreateError(false);
    const res = await fetch('/api/v1/admin/guides', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: newTitle.trim() }),
    }).catch(() => null);
    setCreating(false);
    if (!res?.ok) {
      setCreateError(true);
      return;
    }
    setNewTitle('');
    void loadGuides();
  };

  return (
    <div className="space-y-8" dir="rtl">
      <OpsPageHeader icon={BookOpen} title="מדריכים" description="מדביקים טקסט, ה-AI בונה ממנו מדריך עם פרקים ומשימות, ואתם עורכים ומפרסמים." />

      <OpsArea title="מדריך חדש">
      {/* AI Generator */}
      <section className={cn(opsGlassCardClass, 'ops-lead')}>
        <h2 className="font-bold text-ink flex items-center gap-2 mb-3">
          <Sparkles className="w-5 h-5 text-iris-600" />
          מטקסט, עם AI
        </h2>
        <textarea
          ref={sourceRef}
          aria-invalid={missing === 'source' && sourceText.trim().length < 40}
          value={sourceText}
          onChange={(e) => setSourceText(e.target.value)}
          placeholder="מאמר, תסריט או הערות"
          aria-label="הטקסט שממנו ייבנה המדריך"
          aria-describedby="guide-source-hint"
          className={cn(opsInputClass, 'min-h-[140px] py-3')}
          dir="rtl"
        />
        <p id="guide-source-hint" role="status" className={cn('mt-1.5 text-[13px]', missing === 'source' && sourceText.trim().length < 40 ? 'font-semibold text-coral-800' : 'text-ink-faint')}>
          {sourceText.trim().length < 40 ? (missing === 'source' ? 'חסר טקסט: צריך לפחות 40 תווים.' : 'לפחות 40 תווים.') : 'שום דבר לא נשמר עד שמאשרים את הטיוטה.'}
        </p>

        {aiPhase.phase === 'questions' && (
          <div className="mt-4 space-y-3 ps-4">
            <p className="text-sm font-bold text-iris-900">שאלות חידוד:</p>
            {aiPhase.questions.map((q) => (
              <div key={q}>
                <label className="text-xs font-semibold text-ink-soft">{q}</label>
                <input
                  className={cn(opsInputClass, 'mt-1')}
                  value={clarificationAnswers[q] ?? ''}
                  onChange={(e) =>
                    setClarificationAnswers((prev) => ({ ...prev, [q]: e.target.value }))
                  }
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() => void runAiGenerate(true)}
              className="px-4 py-2 rounded-xl bg-iris-600 text-on-dark text-sm font-bold"
            >
              המשך יצירה
            </button>
          </div>
        )}

        {aiPhase.phase === 'preview' && (
          <div className="mt-4 space-y-4 border-t border-hairline/70 pt-4">
            <div className="flex items-center gap-2 text-iris-900">
              <Eye className="w-4 h-4" />
              <p className="text-sm font-black">תצוגה מקדימה, לאישור לפני פרסום</p>
            </div>
            <div>
              <h3 className="text-lg font-black text-ink">{aiPhase.guide.title}</h3>
              <p className="text-sm text-ink-soft mt-1">{aiPhase.guide.description}</p>
            </div>
            <div className="space-y-3 max-h-[420px] overflow-y-auto ps-1">
              {[...aiPhase.guide.lessons]
                .sort((a, b) => a.sort_order - b.sort_order)
                .map((lesson, i) => (
                  <div key={`${lesson.title}-${i}`} className="guide-glass-card p-3">
                    <p className="font-bold text-sm text-ink">
                      {i + 1}. {lesson.title}
                    </p>
                    <p className="text-xs text-ink-soft mt-0.5">{lesson.description}</p>
                    <div
                      className="lesson-content text-sm mt-2 max-h-32 overflow-hidden"
                      dangerouslySetInnerHTML={{ __html: sanitizeLessonHtml(lesson.text_content) }}
                    />
                  </div>
                ))}
            </div>
            {aiPhase.error ? <Banner tone="danger" title={aiPhase.error} /> : null}
            <Button
              type="button"
              className="text-sm"
              loading={aiPhase.saving}
              onClick={() => void publishPreview(aiPhase.guide, aiPhase.courseId)}
            >
              {aiPhase.saving ? null : <Check className="w-4 h-4" aria-hidden />}
              {aiPhase.saving ? 'שומרים…' : aiPhase.courseId ? 'לשמור את הפרקים החסרים' : 'שמירה כטיוטה'}
            </Button>
          </div>
        )}

        <div className="flex items-center gap-3 mt-4 flex-wrap">
          <Button variant="ai"
            type="button"
            disabled={aiPhase.phase === 'working' || (aiPhase.phase === 'preview' && aiPhase.saving)}
            onClick={() => void runAiGenerate(false)}
            className="w-full text-sm sm:w-auto"
          >
            {aiPhase.phase === 'working' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Wand2 className="w-4 h-4" />
            )}
            {aiPhase.phase === 'working' ? aiPhase.message : 'יצירת מדריך מטקסט'}
          </Button>
          {aiPhase.phase === 'error' && (
            <Banner
              tone="danger"
              className="w-full"
              title={aiPhase.message}
              action={
                <Button type="button" variant="secondary" size="sm" onClick={() => void runAiGenerate(aiPhase.withAnswers)}>
                  לנסות שוב
                </Button>
              }
            />
          )}
          {aiPhase.phase === 'done' && aiPhase.guide_id && (
            <Link
              href={opsHref(`/guides/${aiPhase.guide_id}`)}
              className="text-sm font-bold text-primary-800"
            >
              המדריך נוצר. לעריכה
            </Link>
          )}
        </div>
      </section>

      {/* Quick create */}
      <div className={cn(opsGlassCardClass, 'ops-quiet')}>
        <h2>מדריך ריק, לכתיבה ידנית</h2>
        <div className="flex items-start gap-2">
          <input
            ref={titleRef}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void createEmpty();
            }}
            placeholder="שם המדריך"
            aria-label="שם המדריך"
            aria-invalid={missing === 'title' && !newTitle.trim()}
            className={cn(opsInputClass, 'min-w-0 flex-1')}
          />
          <Button type="button" variant="soft" className="shrink-0 text-sm" loading={creating} onClick={() => void createEmpty()}>
            {creating ? null : <Plus className="h-4 w-4" aria-hidden />}
            יצירה
          </Button>
        </div>
        {missing === 'title' && !newTitle.trim() ? <p role="alert" className="mt-2 text-[13px] font-semibold text-coral-800">חסר שם למדריך.</p> : null}
        {createError ? <Banner tone="danger" className="mt-3 w-full" title="המדריך לא נוצר. אפשר לנסות שוב." /> : null}
      </div>
      </OpsArea>

      <OpsArea
        title="המדריכים שלך"
        actions={
          <Button type="button" variant="info" size="sm" className="min-h-11" loading={syncingRag} onClick={() => void syncAllRag()}>
            {syncingRag ? null : <Database className="w-4 h-4" aria-hidden />}
            לעדכן את הידע של אלמוג
          </Button>
        }
      >
      {syncRagMessage ? <p role="status" className="text-sm font-semibold text-secondary-800">{syncRagMessage}</p> : null}

      {!loading && guides.length > 0 ? (
        <GuidesAlmogKnowledgePanel
          entries={guides.map((g) => ({
            courseId: g.id,
            title: g.title,
            chapterCount: g.lessons?.length ?? 0,
            chunkCount: g.rag?.chunk_count ?? 0,
            indexed: Boolean(g.rag && g.rag.chunk_count > 0),
          }))}
        />
      ) : null}

      {/* List */}
      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        </div>
      ) : loadError ? (
        <ErrorState title="המדריכים לא נטענו" description="אפשר לנסות שוב בעוד רגע." onRetry={() => void loadGuides()} />
      ) : guides.length === 0 ? (
        <p className="text-center text-ink-faint py-8">אין מדריכים עדיין</p>
      ) : (
        <div className="grid gap-3">
          {guides.map((g) => {
            const bg = resolveGuideBackgroundUrl(g.background_image_key);
            return (
              <Link
                key={g.id}
                href={opsHref(`/guides/${g.id}`)}
                className="flex items-center gap-4 rounded-2xl bg-surface p-4 shadow-float ring-1 ring-hairline/70 transition hover:bg-surface-elevated"
              >
                <div
                  className="w-14 h-14 rounded-xl flex-shrink-0 bg-primary-100 overflow-hidden"
                  style={
                    bg
                      ? { backgroundImage: `url(${bg})`, backgroundSize: 'cover' }
                      : undefined
                  }
                >
                  {!bg && <BookOpen className="w-6 h-6 text-primary-600 m-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-ink truncate">{g.title}</p>
                  <p className="text-xs text-ink-faint mt-0.5">
                    {g.lessons?.length === 1 ? 'פרק אחד' : `${g.lessons?.length ?? 0} פרקים`}
                    {g.is_published ? ' · פורסם' : ' · טיוטה'}
                    {g.visibility === 'hidden' ? ' · מוסתר' : ''}
                    {g.is_published && (
                      g.rag && g.rag.chunk_count > 0
                        ? ` · אלמוג: ${g.rag.chunk_count} קטעי ידע`
                        : ' · אלמוג: לא מסונכרן'
                    )}
                  </p>
                </div>
                <span
                  className={cn(
                    'text-xs font-bold px-2.5 py-1 rounded-full',
                    g.is_published
                      ? 'bg-primary-100 text-primary-800'
                      : 'bg-surface text-ink-soft'
                  )}
                >
                  {g.is_published ? 'פעיל' : 'טיוטה'}
                </span>
              </Link>
            );
          })}
        </div>
      )}
      </OpsArea>
    </div>
  );
}
