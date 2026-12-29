'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { OpsArea } from '@/components/admin/OpsArea';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Plus,
  Search,
  Trash2,
  Download,
  Save,
  FileText,
  FlaskConical,
  Settings2,
  X,
  Pencil,
  Layers,
  List as ListIcon,
  MapPin,
  ScrollText,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import {
  opsGlassBtnClass,
  opsGlassBtnInfoClass,
  opsGlassBtnPrimaryClass,
  opsGlassCardClass,
  opsInputClass,
} from '@/components/admin/OpsPanel';
import { Banner, Button } from '@/components/ui';
import { cn } from '@/lib/cn';

type KnowledgeItem = {
  id: string;
  title: string;
  body: string;
  data_type: 'step' | 'course' | 'principle';
  access_level: 'public' | 'premium';
  step_id: string | null;
  course_id: string | null;
  step_number: number | null;
  station_id: string | null;
  station_title: string | null;
  station_order: number | null;
  chunk_count: number;
  created_at: string;
  updated_at: string;
};

type JourneyStepRow = {
  id: string;
  step_number: number;
  title: string;
  journey_stations?: { title?: string | null } | { title?: string | null }[] | null;
};

type DataType = 'step' | 'course' | 'principle';
type AccessLevel = 'public' | 'premium';

type GuideOption = { id: string; title: string };

function stationTitleFromStepRow(s: JourneyStepRow): string {
  const j = s.journey_stations;
  const title =
    Array.isArray(j) && j[0]?.title
      ? j[0].title
      : j && typeof j === 'object' && 'title' in j
        ? (j as { title?: string | null }).title
        : null;
  const t = title && String(title).trim();
  return t || 'ללא תחנה';
}

function journeyStepOptionLabel(s: JourneyStepRow): string {
  return `${stationTitleFromStepRow(s)} · שלב ${s.step_number}: ${s.title}`;
}

function itemListLabel(item: KnowledgeItem, guideTitleById?: Map<string, string>): string {
  if (item.data_type === 'principle') return 'עיקרון · חוק תוכנית';
  if (item.data_type === 'step' && item.step_number != null) {
    const st = item.station_title;
    return st ? `שלב ${item.step_number} · ${st}` : `שלב ${item.step_number}`;
  }
  if (item.course_id) {
    const title = guideTitleById?.get(item.course_id);
    return title ? `מדריך · ${title}` : `מדריך · ${item.course_id}`;
  }
  return item.title || 'ללא כותרת';
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('he-IL', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

/** מזהה אם פריט ידע הוא מחקר מדעי (מסומן בכותרת או בתחילת ה-body על ידי הסנכרון). */
function isResearchItem(item: KnowledgeItem): boolean {
  return item.title.trim().startsWith('מחקר:') || item.body.includes('סוג ידע: מחקר מדעי');
}

/** שם המחקר הנקי (ללא הקידומת "מחקר:"). */
function researchName(item: KnowledgeItem): string {
  const t = item.title.trim().replace(/^מחקר:\s*/, '').trim();
  return t || 'מחקר ללא כותרת';
}

/** מחלץ קטע רב-שורתי שאחרי כותרת מסוימת ב-body, עד הכותרת הבאה. */
function sectionAfter(body: string, label: string): string | null {
  const idx = body.indexOf(label);
  if (idx === -1) return null;
  const rest = body.slice(idx + label.length);
  // עד הכותרת הבאה (שורה שמסתיימת ב-':') או שתי שורות ריקות
  const stop = rest.search(/\n\s*\n|\n[^\n:]{1,40}:\s*\n/);
  const chunk = (stop === -1 ? rest : rest.slice(0, stop)).trim();
  return chunk || null;
}

/** מחלץ ערך של שדה חד-שורתי בתבנית "תווית: ערך". */
function inlineField(body: string, label: string): string | null {
  const re = new RegExp(`(?:^|\\n)${label}\\s*([^\\n]+)`);
  const m = body.match(re);
  return m?.[1]?.trim() || null;
}

/**
 * מחלץ את "מה ידוע מהמחקר" מתוך ה-body שנבנה ב-sync-research-knowledge:
 * מעדיף את הקטע שאחרי "סיכום לאלמוג:", ואם אין — את "ממצאים עיקריים:".
 */
function researchKnownSummary(item: KnowledgeItem): string {
  const body = item.body ?? '';
  return (
    sectionAfter(body, 'סיכום לאלמוג:') ||
    sectionAfter(body, 'ממצאים עיקריים:') ||
    sectionAfter(body, 'משמעות פרקטית לשיעור:') ||
    body.replace(/\s+/g, ' ').trim().slice(0, 240)
  );
}

type ResearchMeta = {
  authors: string | null;
  year: string | null;
  journal: string | null;
  url: string | null;
  evidenceLevel: string | null;
  summary: string;
  findings: string[];
  practical: string | null;
};

/** מפענח את פרטי הציטוט והידע של מחקר מתוך ה-body המובנה. */
function parseResearchMeta(item: KnowledgeItem): ResearchMeta {
  const body = item.body ?? '';
  const findingsBlock = sectionAfter(body, 'ממצאים עיקריים:') ?? '';
  const findings = findingsBlock
    .split('\n')
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter(Boolean);

  return {
    authors: inlineField(body, 'חוקרים:'),
    year: inlineField(body, 'שנה:'),
    journal: inlineField(body, 'כתב עת:'),
    url: inlineField(body, 'קישור:'),
    evidenceLevel: inlineField(body, 'רמת ביטחון/ראיות:'),
    summary: researchKnownSummary(item),
    findings,
    practical: sectionAfter(body, 'משמעות פרקטית לשיעור:'),
  };
}

/** מרכיב שורת ציטוט קצרה: חוקרים · שנה · כתב עת. */
function researchCitationLine(meta: ResearchMeta): string {
  return [meta.authors, meta.year, meta.journal].filter(Boolean).join(' · ');
}

const emptyForm = {
  title: '',
  body: '',
  dataType: 'step' as DataType,
  accessLevel: 'public' as AccessLevel,
  selectedStepId: '',
  courseMode: 'guide' as 'guide' | 'custom',
  guideCourseId: '',
  customCourseId: '',
};

export function AlmogKnowledgeManager() {
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [moreLoading, setMoreLoading] = useState(false);
  /** Only the newest list / detail request may write its answer to the screen. */
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const [searchQ, setSearchQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'organized' | 'research' | 'principles'>(
    'organized'
  );
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const [journeySteps, setJourneySteps] = useState<JourneyStepRow[]>([]);
  const [stepsLoading, setStepsLoading] = useState(true);
  const [stepsError, setStepsError] = useState<string | null>(null);

  const [guides, setGuides] = useState<GuideOption[]>([]);
  const [guidesLoading, setGuidesLoading] = useState(true);
  const guideTitleById = useMemo(
    () => new Map(guides.map((g) => [g.id, g.title])),
    [guides]
  );

  const [form, setForm] = useState(emptyForm);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [syncingResearch, setSyncingResearch] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageErr, setMessageErr] = useState(false);
  const [editorTab, setEditorTab] = useState<'content' | 'meta'>('content');

  const effectiveCourseId = useMemo(() => {
    if (form.dataType !== 'course') return '';
    return (form.courseMode === 'guide' ? form.guideCourseId : form.customCourseId).trim();
  }, [form.courseMode, form.customCourseId, form.dataType, form.guideCourseId]);

  const loadList = useCallback(async (q: string, nextPage = 1) => {
    const request = ++listRequest.current;
    const more = nextPage > 1;
    (more ? setMoreLoading : setListLoading)(true);
    setListError(null);
    try {
      const params = new URLSearchParams({ per_page: '100', page: String(nextPage) });
      if (q.trim()) params.set('q', q.trim());
      const res = await fetch(`/api/v1/admin/almog-knowledge?${params}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        items?: KnowledgeItem[];
        total?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? `שגיאה ${res.status}`);
      if (request !== listRequest.current) return;
      const batch = data.items ?? [];
      setItems((prev) => (more ? [...prev, ...batch.filter((b) => !prev.some((p) => p.id === b.id))] : batch));
      setTotal(data.total ?? batch.length);
      setPage(nextPage);
    } catch {
      if (request !== listRequest.current) return;
      setListError('טעינת הידע נכשלה.');
      if (!more) setItems([]);
    } finally {
      if (request === listRequest.current) {
        setListLoading(false);
        setMoreLoading(false);
      }
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const request = ++detailRequest.current;
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/almog-knowledge/${id}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json()) as { item?: KnowledgeItem; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'הפעולה נכשלה. אפשר לנסות שוב.');
      const item = data.item;
      if (!item) throw new Error('לא נמצא');
      if (request !== detailRequest.current) return;

      setForm({
        title: item.title,
        body: item.body,
        dataType: item.data_type,
        accessLevel: item.access_level,
        selectedStepId: item.step_id ?? '',
        // Shown as a guide once the guides list has it (effect below); reloading here would undo unsaved edits.
        courseMode: item.course_id ? 'custom' : 'guide',
        guideCourseId: '',
        customCourseId: item.course_id ?? '',
      });
    } catch (e) {
      if (request !== detailRequest.current) return;
      setMessage(hebrewError(e, 'הטעינה נכשלה. אפשר לנסות שוב.'));
      setMessageErr(true);
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
  }, []);

  const loadedCourseId = form.courseMode === 'custom' ? form.customCourseId : '';
  useEffect(() => {
    if (!loadedCourseId || !guideTitleById.has(loadedCourseId)) return;
    setForm((f) => ({ ...f, courseMode: 'guide', guideCourseId: loadedCourseId, customCourseId: '' }));
  }, [loadedCourseId, guideTitleById]);

  useEffect(() => {
    const t = setTimeout(() => void loadList(searchQ), 280);
    return () => clearTimeout(t);
  }, [searchQ, loadList]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setGuidesLoading(true);
      try {
        const res = await fetch('/api/v1/admin/guides', { credentials: 'include' });
        const data = (await res.json().catch(() => null)) as
          | { guides?: Array<{ id: string; title: string }> }
          | null;
        if (!cancelled && data?.guides) {
          setGuides(data.guides.map((g) => ({ id: g.id, title: g.title })));
        }
      } catch {
        /* ignore — custom id fallback remains available */
      } finally {
        if (!cancelled) setGuidesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStepsLoading(true);
      setStepsError(null);
      try {
        const res = await fetch('/api/v1/admin/journey-steps', { credentials: 'include' });
        const data = (await res.json().catch(() => null)) as JourneyStepRow[] | { error?: string } | null;
        if (!res.ok) {
          const err =
            data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
              ? data.error
              : `שגיאה ${res.status}`;
          if (!cancelled) setStepsError(err);
          return;
        }
        if (!Array.isArray(data)) {
          if (!cancelled) setStepsError('תגובת שרת לא צפויה');
          return;
        }
        const sorted = [...data].sort((a, b) => (a.step_number ?? 0) - (b.step_number ?? 0));
        if (!cancelled) setJourneySteps(sorted);
      } catch {
        if (!cancelled) setStepsError('שגיאת רשת בטעינת צעדים');
      } finally {
        if (!cancelled) setStepsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (selectedId && !isNew) void loadDetail(selectedId);
  }, [selectedId, isNew, loadDetail]);

  const closeEditor = useCallback(() => {
    setSelectedId(null);
    setIsNew(false);
    setForm(emptyForm);
  }, []);

  const editorOpen = isNew || selectedId != null;
  useEffect(() => {
    if (!editorOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !deleting && !deleteOpen) closeEditor();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [editorOpen, saving, deleting, deleteOpen, closeEditor]);

  const startNew = () => {
    setSelectedId(null);
    setIsNew(true);
    setEditorTab('content');
    setForm({
      ...emptyForm,
      selectedStepId: journeySteps[0]?.id ?? '',
      guideCourseId: guides[0]?.id ?? '',
    });
    setMessage(null);
    setMessageErr(false);
  };

  const selectItem = (id: string) => {
    setSelectedId(id);
    setIsNew(false);
    setEditorTab('content');
    setMessage(null);
    setMessageErr(false);
  };

  const groupedItems = useMemo(() => {
    const stepItems = items.filter((i) => i.data_type === 'step');
    const courseItems = items.filter((i) => i.data_type === 'course');
    const principleItems = items.filter((i) => i.data_type === 'principle');
    return { stepItems, courseItems, principleItems };
  }, [items]);

  const principleItems = useMemo(
    () => items.filter((i) => i.data_type === 'principle'),
    [items]
  );

  /** קיבוץ היררכי לתצוגה מסודרת: תחנה → צעד → פריטי ידע (מחקרים ואחרים). */
  const organizedStations = useMemo(() => {
    type StepGroup = {
      stepId: string | null;
      stepNumber: number | null;
      stepTitle: string;
      items: KnowledgeItem[];
    };
    type StationGroup = {
      stationKey: string;
      stationTitle: string;
      stationOrder: number;
      steps: StepGroup[];
    };

    const stepItems = items.filter((i) => i.data_type === 'step');
    const stationMap = new Map<string, StationGroup>();

    for (const item of stepItems) {
      const stationKey = item.station_id ?? (item.station_title ? `t:${item.station_title}` : 'none');
      const stationTitle = item.station_title?.trim() || 'ללא תחנה';
      const stationOrder = item.station_order ?? 9999;

      let station = stationMap.get(stationKey);
      if (!station) {
        station = { stationKey, stationTitle, stationOrder, steps: [] };
        stationMap.set(stationKey, station);
      }

      const stepKey = item.step_id ?? `n:${item.step_number ?? '?'}`;
      let step = station.steps.find((s) => (s.stepId ?? `n:${s.stepNumber ?? '?'}`) === stepKey);
      if (!step) {
        step = {
          stepId: item.step_id,
          stepNumber: item.step_number,
          stepTitle: '',
          items: [],
        };
        station.steps.push(step);
      }
      step.items.push(item);
    }

    // השלמת כותרת הצעד מתוך רשימת הצעדים שנטענה
    const stepTitleById = new Map(journeySteps.map((s) => [s.id, s.title]));
    for (const station of stationMap.values()) {
      for (const step of station.steps) {
        if (step.stepId && stepTitleById.has(step.stepId)) {
          step.stepTitle = stepTitleById.get(step.stepId) ?? '';
        }
        step.items.sort((a, b) => {
          const ra = isResearchItem(a) ? 0 : 1;
          const rb = isResearchItem(b) ? 0 : 1;
          if (ra !== rb) return ra - rb;
          return a.title.localeCompare(b.title, 'he');
        });
      }
      station.steps.sort((a, b) => (a.stepNumber ?? 9999) - (b.stepNumber ?? 9999));
    }

    return [...stationMap.values()].sort((a, b) => a.stationOrder - b.stationOrder);
  }, [items, journeySteps]);

  /** כל פריטי המחקר שהמודל מכיר. */
  const researchItems = useMemo(() => items.filter(isResearchItem), [items]);

  /** קיבוץ מחקרים לפי תחנה → צעד, לתצוגת "אילו מחקרים המודל יודע". */
  const researchByStation = useMemo(() => {
    type StationGroup = {
      stationKey: string;
      stationTitle: string;
      stationOrder: number;
      steps: Array<{
        stepKey: string;
        stepNumber: number | null;
        stepTitle: string;
        items: KnowledgeItem[];
      }>;
    };

    const stepTitleById = new Map(journeySteps.map((s) => [s.id, s.title]));
    const stationMap = new Map<string, StationGroup>();

    for (const item of researchItems) {
      const stationKey = item.station_id ?? (item.station_title ? `t:${item.station_title}` : 'none');
      const stationTitle = item.station_title?.trim() || 'ללא תחנה';
      const stationOrder = item.station_order ?? 9999;

      let station = stationMap.get(stationKey);
      if (!station) {
        station = { stationKey, stationTitle, stationOrder, steps: [] };
        stationMap.set(stationKey, station);
      }

      const stepKey = item.step_id ?? `n:${item.step_number ?? '?'}`;
      let step = station.steps.find((s) => s.stepKey === stepKey);
      if (!step) {
        step = {
          stepKey,
          stepNumber: item.step_number,
          stepTitle: (item.step_id && stepTitleById.get(item.step_id)) || '',
          items: [],
        };
        station.steps.push(step);
      }
      step.items.push(item);
    }

    for (const station of stationMap.values()) {
      for (const step of station.steps) {
        step.items.sort((a, b) => researchName(a).localeCompare(researchName(b), 'he'));
      }
      station.steps.sort((a, b) => (a.stepNumber ?? 9999) - (b.stepNumber ?? 9999));
    }

    return [...stationMap.values()].sort((a, b) => a.stationOrder - b.stationOrder);
  }, [researchItems, journeySteps]);

  const save = async () => {
    if (!form.body.trim()) {
      setMessage('נדרש תוכן');
      setMessageErr(true);
      return;
    }
    if (form.dataType === 'step' && !form.selectedStepId) {
      setMessage('בחרו שלב');
      setMessageErr(true);
      return;
    }
    if (form.dataType === 'course' && !effectiveCourseId) {
      setMessage('בחרו מדריך');
      setMessageErr(true);
      return;
    }

    setSaving(true);
    setMessage(null);
    setMessageErr(false);

    const payload = {
      title: form.title.trim() || 'ללא כותרת',
      body: form.body,
      dataType: form.dataType,
      accessLevel: form.accessLevel,
      ...(form.dataType === 'step'
        ? { stepId: form.selectedStepId }
        : form.dataType === 'course'
          ? { courseId: effectiveCourseId }
          : {}),
    };

    try {
      const url = isNew
        ? '/api/v1/admin/almog-knowledge'
        : `/api/v1/admin/almog-knowledge/${selectedId}`;
      const res = await fetch(url, {
        method: isNew ? 'POST' : 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { item?: KnowledgeItem; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'שמירה נכשלה');

      const saved = data.item;
      setMessage(isNew ? 'נוסף והוטמע בהצלחה' : 'עודכן והוטמע מחדש');
      setMessageErr(false);
      setIsNew(false);
      if (saved?.id) {
        setSelectedId(saved.id);
        if (!isNew) void loadDetail(saved.id); // a new document is loaded by the selection effect
      }
      void loadList(searchQ);
    } catch (e) {
      setMessage(hebrewError(e, 'הפעולה נכשלה. אפשר לנסות שוב.'));
      setMessageErr(true);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const targetId = pendingDeleteId ?? selectedId;
    if (!targetId) return;
    setDeleting(true);
    setDeleteOpen(false);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/admin/almog-knowledge/${targetId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'מחיקה נכשלה');
      setMessage('נמחק');
      setMessageErr(false);
      if (targetId === selectedId) {
        setSelectedId(null);
        setIsNew(false);
        setForm(emptyForm);
      }
      void loadList(searchQ);
    } catch (e) {
      setMessage(hebrewError(e, 'המחיקה נכשלה. אפשר לנסות שוב.'));
      setMessageErr(true);
    } finally {
      setDeleting(false);
      setPendingDeleteId(null);
    }
  };

  const runBackfill = async () => {
    setBackfilling(true);
    setMessage(null);
    setMessageErr(false);
    try {
      const res = await fetch('/api/v1/admin/almog-knowledge/backfill', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as {
        imported?: number;
        legacyBatches?: number;
        error?: string;
        errors?: string[];
      };
      if (!res.ok) throw new Error(data.error ?? 'ייבוא נכשל');
      setMessage(
        `יובאו ${data.imported ?? 0} מסמכים מתוך ${data.legacyBatches ?? 0} אצוות ישנות`
      );
      void loadList(searchQ);
    } catch (e) {
      setMessage(hebrewError(e, 'הייבוא נכשל. אפשר לנסות שוב.'));
      setMessageErr(true);
    } finally {
      setBackfilling(false);
    }
  };

  const syncAllResearch = async () => {
    setSyncingResearch(true);
    setMessage(null);
    setMessageErr(false);
    try {
      const res = await fetch('/api/v1/admin/research/sync-all', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as {
        researchesSynced?: number;
        stepsSynced?: number;
        stepsScanned?: number;
        error?: string;
        errors?: string[];
      };
      if (!res.ok) throw new Error(data.error ?? 'סנכרון נכשל');
      const suffix = data.errors?.length ? ` שגיאות: ${data.errors.join(' | ')}` : '';
      setMessage(
        `סונכרנו ${data.researchesSynced ?? 0} מחקרים מתוך ${data.stepsScanned ?? 0} שלבים עם מחקרים מוכנים.${suffix}`
      );
      setMessageErr(Boolean(data.errors?.length));
      void loadList(searchQ);
    } catch (e) {
      setMessage(hebrewError(e, 'עדכון המחקרים נכשל. אפשר לנסות שוב.'));
      setMessageErr(true);
    } finally {
      setSyncingResearch(false);
    }
  };

  const searching = searchQ.trim() !== '';
  const canBackfill = total === 0 && !listLoading && !listError && !searching;

  return (
    <div className="space-y-4">
      <ConfirmDialog
        open={deleteOpen}
        title="מחיקת ידע"
        message="למחוק את המסמך ואת כל החלקים שהוטמעו באינדקס? לא ניתן לשחזר."
        confirmLabel="מחיקה"
        cancelLabel="ביטול"
        danger
        busy={deleting}
        onConfirm={() => void remove()}
        onCancel={() => {
          if (deleting) return;
          setDeleteOpen(false);
          setPendingDeleteId(null);
        }}
      />

      <OpsArea
          title="ספריית הידע"
          description={listLoading || listError ? undefined : searching ? `${total} תוצאות` : `${total} מסמכים`}
          actions={
            <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-none sm:flex sm:flex-wrap">
              {canBackfill ? (
                <button
                  type="button"
                  onClick={() => void runBackfill()}
                  disabled={backfilling}
                  className={`${opsGlassBtnClass} min-h-11 px-3 py-2 text-sm disabled:opacity-60`}
                >
                  {backfilling ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  ייבוא ידע קיים
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void syncAllResearch()}
                disabled={syncingResearch}
                className={opsGlassBtnInfoClass}
              >
                {syncingResearch ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FlaskConical className="w-4 h-4" />
                )}
                לעדכן מחקרים מהמסע
              </button>
              <button
                type="button"
                onClick={startNew}
                className={opsGlassBtnPrimaryClass}
              >
                <Plus className="w-4 h-4" />
                הוספת ידע
              </button>
            </div>
          }
      >

      {message && !editorOpen ? (
        <p
          className={`text-sm font-medium rounded-xl px-3 py-2 ${
            messageErr
              ? 'text-coral-800 bg-coral-50 border border-coral-200'
              : 'text-primary-800 bg-primary-50 border border-primary-200'
          }`}
        >
          {message}
        </p>
      ) : null}

      <div>
        <section className="flex flex-col overflow-hidden rounded-3xl bg-surface shadow-float ring-1 ring-hairline/70">
          <div className="p-3 border-b border-hairline space-y-3">
            <div className="relative">
              <Search className="absolute inset-s-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-faint" />
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="חיפוש בכותרת או בתוכן"
                className={`${opsInputClass} ps-10`}
                dir="rtl"
              />
            </div>
            <div className="flex gap-1 rounded-2xl bg-surface-sunken p-1">
              {(
                [
                  { key: 'organized', label: 'לפי תחנה', icon: Layers },
                  { key: 'principles', label: 'עקרונות', icon: ScrollText },
                  { key: 'research', label: 'מחקרים', icon: FlaskConical },
                  { key: 'list', label: 'רשימה', icon: ListIcon },
                ] as const
              ).map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setViewMode(key)}
                  className={cn(
                    'flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-all sm:text-sm',
                    viewMode === key
                      ? 'bg-primary-700 text-on-dark'
                      : 'text-ink-soft hover:bg-surface-elevated',
                  )}
                >
                  <Icon className="hidden h-4 w-4 sm:block" aria-hidden />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {listLoading ? (
            <p className="p-8 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
            </p>
          ) : listError && items.length === 0 ? (
            <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center text-sm text-coral-800">
              {listError}
              <Button size="sm" variant="secondary" onClick={() => void loadList(searchQ)}>לנסות שוב</Button>
            </div>
          ) : items.length === 0 ? (
            <p className="p-6 text-center text-sm text-ink-faint">
              {searching ? 'אין תוצאות לחיפוש הזה.' : 'אין עדיין ידע שמור. אפשר להוסיף מסמך או לייבא מהאינדקס הישן.'}
            </p>
          ) : viewMode === 'organized' ? (
            <div className="overflow-y-auto flex-1 p-2 sm:p-3 space-y-3">
              {organizedStations.length === 0 ? (
                <p className="p-6 text-center text-sm text-ink-faint">
                  אין ידע משויך לשלבים. עברו לתצוגת רשימה כדי לראות ידע לפי קורס.
                </p>
              ) : (
                organizedStations.map((station) => (
                  <div
                    key={station.stationKey}
                    className="overflow-hidden rounded-2xl ring-1 ring-hairline/70"
                  >
                    <div className="flex items-center gap-2 px-3 py-2 border-b border-hairline/70 bg-surface-sunken">
                      <MapPin className="h-4 w-4 text-primary-700" aria-hidden />
                      <h3 className="text-sm font-black text-ink">{station.stationTitle}</h3>
                      <span className="ms-auto text-xs font-bold text-ink-faint">
                        {station.steps.length === 1 ? 'צעד אחד' : `${station.steps.length} צעדים`}
                      </span>
                    </div>
                    <div className="divide-y divide-hairline/60">
                      {station.steps.map((step) => (
                        <div key={step.stepId ?? `n-${step.stepNumber}`} className="px-3 py-2">
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-md bg-surface-sunken px-1.5 text-xs font-bold text-ink-soft">
                              {step.stepNumber ?? '?'}
                            </span>
                            <p className="text-xs font-bold text-ink-soft truncate">
                              {step.stepTitle || `שלב ${step.stepNumber ?? ''}`}
                            </p>
                          </div>
                          <ul className="space-y-1.5">
                            {step.items.map((item) => {
                              const research = isResearchItem(item);
                              return (
                                <li
                                  key={item.id}
                                  className={cn(
                                    'py-2',
                                  )}
                                >
                                  <div className="flex items-start gap-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        {research ? (
                                          <FlaskConical className="h-3.5 w-3.5 shrink-0 text-iris-600" aria-hidden />
                                        ) : (
                                          <FileText className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
                                        )}
                                        <p className="truncate text-sm font-bold text-ink">
                                          {research ? researchName(item) : item.title}
                                        </p>
                                      </div>
                                      <p className="mt-1 text-xs leading-relaxed text-ink-soft line-clamp-3">
                                        <span className="font-bold text-ink-faint">
                                          {research ? 'מה ידוע מהמחקר: ' : ''}
                                        </span>
                                        {research
                                          ? researchKnownSummary(item)
                                          : item.body.replace(/\s+/g, ' ').trim().slice(0, 200)}
                                      </p>
                                      <p className="mt-1 text-xs text-ink-faint">
                                        {item.chunk_count} חלקים · {formatDate(item.updated_at)}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 gap-1">
                                      <button
                                        type="button"
                                        onClick={() => selectItem(item.id)}
                                        title="עריכה" aria-label="עריכה"
                                        className="grid size-11 place-items-center rounded-xl text-ink-soft transition hover:bg-surface-sunken hover:text-ink"
                                      >
                                        <Pencil className="size-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPendingDeleteId(item.id);
                                          setDeleteOpen(true);
                                        }}
                                        title="מחיקה"
                                        aria-label="מחיקה"
                                        className="grid size-11 place-items-center rounded-xl text-coral-800 transition hover:bg-coral-500/10"
                                      >
                                        <Trash2 className="size-4" />
                                      </button>
                                    </div>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : viewMode === 'research' ? (
            <div className="overflow-y-auto flex-1 p-2 sm:p-3 space-y-3">
              <div className="flex items-center gap-2 px-1 py-2">
                <FlaskConical className="h-4 w-4 shrink-0 text-iris-600" aria-hidden />
                <p className="text-sm text-ink-soft">
                  אלמוג מכיר {researchItems.length} מחקרים
                  {searchQ.trim() ? ' התואמים לחיפוש' : ''}. אלה המחקרים שהמודל יכול להישען עליהם בשיחות.
                </p>
              </div>
              {researchItems.length === 0 ? (
                <p className="p-6 text-center text-sm text-ink-faint">
                  אין עדיין מחקרים מסונכרנים. הוסיפו מחקרים לשלבי המסע וסנכרנו אותם לאלמוג.
                </p>
              ) : (
                researchByStation.map((station) => (
                  <div
                    key={station.stationKey}
                    className="overflow-hidden rounded-2xl ring-1 ring-hairline/70"
                  >
                    <div className="flex items-center gap-2 px-3 py-2 border-b border-hairline/70 bg-surface-sunken">
                      <MapPin className="h-4 w-4 text-iris-700" aria-hidden />
                      <h3 className="text-sm font-black text-ink">{station.stationTitle}</h3>
                      <span className="ms-auto text-xs font-bold text-ink-faint">
                        {station.steps.reduce((n, s) => n + s.items.length, 0)} מחקרים
                      </span>
                    </div>
                    <div className="divide-y divide-hairline/60">
                      {station.steps.map((step) => (
                        <div key={step.stepKey} className="px-3 py-2">
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-md bg-surface-sunken px-1.5 text-xs font-bold text-ink-soft">
                              {step.stepNumber ?? '?'}
                            </span>
                            <p className="text-xs font-bold text-ink-soft truncate">
                              {step.stepTitle || `שלב ${step.stepNumber ?? ''}`}
                            </p>
                          </div>
                          <ul className="space-y-2">
                            {step.items.map((item) => {
                              const meta = parseResearchMeta(item);
                              const citation = researchCitationLine(meta);
                              return (
                                <li
                                  key={item.id}
                                  className="py-2.5"
                                >
                                  <div className="flex items-start gap-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-start gap-1.5">
                                        <FlaskConical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-iris-600" aria-hidden />
                                        <p className="text-sm font-black text-ink">
                                          {researchName(item)}
                                        </p>
                                      </div>
                                      {citation ? (
                                        <p className="mt-0.5 ps-5 text-xs font-medium text-iris-800/80">
                                          {citation}
                                        </p>
                                      ) : null}
                                      <div className="mt-1.5 flex flex-wrap gap-1.5 ps-5">
                                        {meta.evidenceLevel ? (
                                          <span className="inline-flex items-center rounded-full border border-primary-600/35 bg-surface/85 px-2 py-0.5 text-xs font-bold text-primary-800">
                                            ראיות: {meta.evidenceLevel}
                                          </span>
                                        ) : null}
                                        {meta.url ? (
                                          <a
                                            href={meta.url}
                                            target="_blank"
                                            rel="noreferrer noopener"
                                            className="inline-flex items-center rounded-full border border-hairline bg-surface/85 px-2 py-0.5 text-xs font-bold text-primary-700 hover:bg-surface-sunken"
                                          >
                                            למקור
                                          </a>
                                        ) : null}
                                      </div>
                                      <p className="mt-1.5 ps-5 text-xs leading-relaxed text-ink-soft">
                                        <span className="font-bold text-ink-faint">מה אלמוג יודע: </span>
                                        {meta.summary}
                                      </p>
                                      {meta.findings.length ? (
                                        <ul className="mt-1.5 list-disc space-y-0.5 ps-9 text-xs leading-relaxed text-ink-soft">
                                          {meta.findings.slice(0, 3).map((f, idx) => (
                                            <li key={idx}>{f}</li>
                                          ))}
                                        </ul>
                                      ) : null}
                                      <p className="mt-1.5 ps-5 text-xs text-ink-faint">
                                        {item.chunk_count} חלקים · עודכן {formatDate(item.updated_at)}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 gap-1">
                                      <button
                                        type="button"
                                        onClick={() => selectItem(item.id)}
                                        title="עריכה" aria-label="עריכה"
                                        className="grid size-11 place-items-center rounded-xl text-ink-soft transition hover:bg-surface-sunken hover:text-ink"
                                      >
                                        <Pencil className="size-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPendingDeleteId(item.id);
                                          setDeleteOpen(true);
                                        }}
                                        title="מחיקה"
                                        aria-label="מחיקה"
                                        className="grid size-11 place-items-center rounded-xl text-coral-800 transition hover:bg-coral-500/10"
                                      >
                                        <Trash2 className="size-4" />
                                      </button>
                                    </div>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : viewMode === 'principles' ? (
            <div className="overflow-y-auto flex-1 p-2 sm:p-3 space-y-3">
              <div className="flex items-start gap-2 px-1 py-2">
                <ScrollText className="mt-0.5 h-4 w-4 shrink-0 text-iris-600" aria-hidden />
                <p className="text-sm text-ink-soft">
                  עקרונות וחוקי תוכנית שאלמוג שולף מהשיחה לפי הצורך. כתבו בשפה טבעית
                  (חוקי התוכנית, איך להתמודד עם מצבים).
                </p>
              </div>
              {principleItems.length === 0 ? (
                <p className="p-6 text-center text-sm text-ink-faint">
                  אין עדיין עקרונות. הוסיפו ידע ובחרו שיוך &quot;עיקרון / חוק תוכנית&quot;.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {principleItems.map((item) => (
                    <li
                      key={item.id}
                      className="border-b border-hairline/60 px-1 py-3 last:border-0"
                    >
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <ScrollText className="h-3.5 w-3.5 shrink-0 text-iris-500" aria-hidden />
                            <p className="truncate text-sm font-bold text-ink">{item.title}</p>
                            {item.access_level === 'premium' ? (
                              <span className="inline-flex items-center rounded-full border border-accent-600/35 bg-surface/85 px-2 py-0.5 text-xs font-bold text-accent-800">
                                פרימיום
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-ink-soft line-clamp-3">
                            {item.body.replace(/\s+/g, ' ').trim().slice(0, 240)}
                          </p>
                          <p className="mt-1 text-xs text-ink-faint">
                            {item.chunk_count} חלקים · {formatDate(item.updated_at)}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <button
                            type="button"
                            onClick={() => selectItem(item.id)}
                            title="עריכה" aria-label="עריכה"
                            className="grid size-11 place-items-center rounded-xl text-ink-soft transition hover:bg-surface-sunken hover:text-ink"
                          >
                            <Pencil className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingDeleteId(item.id);
                              setDeleteOpen(true);
                            }}
                            title="מחיקה"
                            aria-label="מחיקה"
                            className="grid size-11 place-items-center rounded-xl text-coral-800 transition hover:bg-coral-500/10"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <ul className="overflow-y-auto flex-1 divide-y divide-hairline/60">
              {groupedItems.stepItems.length > 0 ? (
                <li>
                  <p className="px-3 py-2 text-xs font-black text-primary-800/70 bg-primary-50/50">
                    לפי שלב במסע
                  </p>
                  <ul>
                    {groupedItems.stepItems.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => selectItem(item.id)}
                          className={[
                            'w-full text-start px-3 py-2.5 hover:bg-primary-50/80 transition-colors',
                            selectedId === item.id && !isNew ? 'bg-primary-50' : '',
                          ].join(' ')}
                        >
                          <p className="font-bold text-sm text-ink truncate">{item.title}</p>
                          <p className="text-xs text-ink-faint">{itemListLabel(item, guideTitleById)}</p>
                          <p className="text-xs text-ink-faint mt-0.5">
                            {item.chunk_count} חלקים · {formatDate(item.updated_at)}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : null}
              {groupedItems.courseItems.length > 0 ? (
                <li>
                  <p className="px-3 py-2 text-xs font-black text-accent-900/70 bg-accent-50/50">
                    לפי מדריך
                  </p>
                  <ul>
                    {groupedItems.courseItems.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => selectItem(item.id)}
                          className={[
                            'w-full text-start px-3 py-2.5 hover:bg-accent-50/80 transition-colors',
                            selectedId === item.id && !isNew ? 'bg-accent-50' : '',
                          ].join(' ')}
                        >
                          <p className="font-bold text-sm text-ink truncate">{item.title}</p>
                          <p className="text-xs text-ink-faint">{itemListLabel(item, guideTitleById)}</p>
                          <p className="text-xs text-ink-faint mt-0.5">
                            {item.chunk_count} חלקים · {formatDate(item.updated_at)}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : null}
              {groupedItems.principleItems.length > 0 ? (
                <li>
                  <p className="px-3 py-2 text-xs font-black text-iris-900/70 bg-iris-50/50">
                    עקרונות וחוקי תוכנית
                  </p>
                  <ul>
                    {groupedItems.principleItems.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => selectItem(item.id)}
                          className={[
                            'w-full text-start px-3 py-2.5 hover:bg-iris-50/80 transition-colors',
                            selectedId === item.id && !isNew ? 'bg-iris-50' : '',
                          ].join(' ')}
                        >
                          <p className="font-bold text-sm text-ink truncate">{item.title}</p>
                          <p className="text-xs text-ink-faint">{itemListLabel(item, guideTitleById)}</p>
                          <p className="text-xs text-ink-faint mt-0.5">
                            {item.chunk_count} חלקים · {formatDate(item.updated_at)}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : null}
            </ul>
          )}
          {!listLoading && items.length > 0 && items.length < total ? (
            <div className="flex flex-wrap items-center justify-center gap-3 border-t border-hairline p-3 text-sm text-ink-soft">
              <span role={listError ? 'alert' : undefined}>{listError ?? `מוצגים ${items.length} מתוך ${total}`}</span>
              <Button size="sm" variant="secondary" loading={moreLoading} onClick={() => void loadList(searchQ, page + 1)}>
                {listError ? 'לנסות שוב' : 'להציג עוד'}
              </Button>
            </div>
          ) : null}
        </section>

      </div>

      </OpsArea>

      {editorOpen ? (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label={isNew ? 'מסמך ידע חדש' : 'עריכת מסמך ידע'}
          className="fixed inset-0 z-55 flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <button
            type="button"
            aria-label="סגירה"
            onClick={() => !saving && !deleting && closeEditor()}
            className="absolute inset-0 bg-ink-900/40"
          />
          <div
            className="relative flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[1.75rem] shadow-lift ring-1 ring-gc/50 sm:rounded-[1.75rem] bg-surface"
          >

            {/* כותרת + טאבים */}
            <header className="relative shrink-0 border-b border-hairline bg-surface px-4 pb-3 pt-4 sm:px-6">
              <button
                type="button"
                onClick={() => !saving && !deleting && closeEditor()}
                disabled={saving || deleting}
                className="absolute inset-e-2 top-2 inline-flex size-11 items-center justify-center rounded-xl text-ink-soft transition hover:bg-surface-elevated disabled:opacity-50 sm:inset-e-4 sm:top-4"
                aria-label="סגירה"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-3 pe-10">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary-700 text-on-dark shadow-lg ring-1 ring-gc/55">
                  <FileText className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-xl font-extrabold text-ink">
                    {isNew ? 'הוספת ידע לאלמוג' : form.title || 'עריכת ידע'}
                  </h2>
                  <p className="truncate text-xs text-ink-soft">אלמוג ישתמש בזה בשיחות מיד אחרי השמירה.</p>
                </div>
              </div>

              <div className="mt-4 flex gap-1.5 rounded-2xl bg-surface ring-1 ring-hairline/70 p-1">
                {(
                  [
                    { key: 'content', label: 'תוכן', icon: FileText },
                    { key: 'meta', label: 'שיוך והגדרות', icon: Settings2 },
                  ] as const
                ).map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setEditorTab(key)}
                    className={cn(
                      'flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold transition-all sm:text-sm',
                      editorTab === key
                        ? 'bg-primary-700 text-on-dark'
                        : 'text-ink-soft hover:bg-surface-elevated',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            </header>
            {message ? <Banner tone={messageErr ? 'danger' : 'success'} title={message} className="mx-4 mt-3 shrink-0 sm:mx-6" /> : null}

            {/* גוף */}
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              {detailLoading && !isNew ? (
                <p className="flex justify-center py-20">
                  <Loader2 className="w-7 h-7 animate-spin text-primary-700" />
                </p>
              ) : (
                <>
                  {editorTab === 'content' ? (
                    <div className="space-y-4">
                      <label className="block">
                        <span className="text-xs font-bold text-ink-soft">כותרת (לניהול)</span>
                        <input
                          value={form.title}
                          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                          className={`${opsInputClass} mt-1`}
                          placeholder="למשל: טיפים לארוחת ערב"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs font-bold text-ink-soft">תוכן לאימון</span>
                        <textarea
                          value={form.body}
                          onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                          required
                          rows={12}
                          className={`${opsInputClass} mt-1 min-h-72 resize-y rounded-2xl px-4 py-3 text-[15px]`}
                          placeholder="הדביקו כאן את החומר המלא..."
                        />
                      </label>
                    </div>
                  ) : null}

                  {editorTab === 'meta' ? (
                    <div className="space-y-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block">
                          <span className="text-xs font-bold text-ink-soft">שיוך</span>
                          <select
                            value={form.dataType}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, dataType: e.target.value as DataType }))
                            }
                            className={`${opsInputClass} mt-1`}
                          >
                            <option value="step">שלב במסע</option>
                            <option value="course">מדריך</option>
                            <option value="principle">עיקרון / חוק תוכנית</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-xs font-bold text-ink-soft">גישה</span>
                          <select
                            value={form.accessLevel}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, accessLevel: e.target.value as AccessLevel }))
                            }
                            className={`${opsInputClass} mt-1`}
                          >
                            <option value="public">ציבורי (לפי התקדמות)</option>
                            <option value="premium">פרימיום (לפי מדריך)</option>
                          </select>
                        </label>
                      </div>

                      {form.dataType === 'principle' ? (
                        <div className="rounded-2xl border border-hairline bg-surface/85 p-3">
                          <p className="text-xs font-bold text-iris-950">עיקרון / חוק תוכנית</p>
                          <p className="mt-1 text-xs leading-relaxed text-iris-900/80">
                            כתבו בשפה טבעית חוק או הנחיה, למשל &quot;חוקי התוכנית&quot; או &quot;איך
                            להתמודד עם X&quot;. העיקרון גלובלי (לא משויך לשלב/קורס) ואלמוג שולף אותו
                            מהשיחה לפי הרלוונטיות. גישה &quot;פרימיום&quot; תוצג רק למשתמשים רשומים לקורס.
                          </p>
                        </div>
                      ) : form.dataType === 'step' ? (
                        <div className="rounded-2xl border border-hairline bg-surface/85 p-3">
                          <label htmlFor="almog-knowledge-step" className="block text-xs font-bold text-primary-950">
                            שלב
                          </label>
                          {stepsLoading ? (
                            <p className="text-sm mt-1">טוען...</p>
                          ) : stepsError ? (
                            <p className="text-sm text-coral-800 mt-1">{stepsError}</p>
                          ) : (
                            <select
                              id="almog-knowledge-step"
                              value={form.selectedStepId}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, selectedStepId: e.target.value }))
                              }
                              className={`${opsInputClass} mt-1`}
                            >
                              {journeySteps.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {journeyStepOptionLabel(s)}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-2xl bg-accent-100 p-3 space-y-2">
                          <span className="text-xs font-bold text-accent-950">מדריך</span>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, courseMode: 'guide' }))}
                              className={cn(
                                opsGlassBtnClass,
                                'px-3 py-1',
                                form.courseMode === 'guide' && 'border-accent-400/60 bg-accent-500/20 text-accent-900',
                              )}
                            >
                              מהרשימה
                            </button>
                            <button
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, courseMode: 'custom' }))}
                              className={cn(
                                opsGlassBtnClass,
                                'px-3 py-1',
                                form.courseMode === 'custom' && 'border-accent-400/60 bg-accent-500/20 text-accent-900',
                              )}
                            >
                              מזהה מותאם
                            </button>
                          </div>
                          {form.courseMode === 'guide' ? (
                            guidesLoading ? (
                              <p className="text-sm">טוען מדריכים…</p>
                            ) : guides.length === 0 ? (
                              <p className="text-xs text-accent-900/80">
                                אין מדריכים עדיין. צרו מדריך במסך &quot;מדריכים&quot;, או השתמשו במזהה מותאם.
                              </p>
                            ) : (
                              <select
                                value={form.guideCourseId}
                                onChange={(e) =>
                                  setForm((f) => ({ ...f, guideCourseId: e.target.value }))
                                }
                                className={opsInputClass}
                              >
                                <option value="">בחרו מדריך…</option>
                                {guides.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.title}
                                  </option>
                                ))}
                              </select>
                            )
                          ) : (
                            <input
                              value={form.customCourseId}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, customCourseId: e.target.value }))
                              }
                              className={opsInputClass}
                              placeholder="מזהה מדריך"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {/* פעולות */}
            <footer className="shrink-0 border-t border-hairline bg-background-card/25 px-4 py-3 sm:px-6">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={saving || deleting}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-primary-700 px-4 py-3 text-sm font-black text-on-dark shadow-lg transition active:scale-[0.99] disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {saving ? 'שומר…' : 'שמירה'}
                </button>
                {!isNew && selectedId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDeleteId(selectedId);
                      setDeleteOpen(true);
                    }}
                    disabled={saving || deleting}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-coral-600/35 bg-surface/85 px-4 py-3 text-sm font-bold text-coral-800 transition hover:bg-coral-100/80 disabled:opacity-60"
                  >
                    {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    <span className="hidden sm:inline">מחיקה</span>
                  </button>
                ) : null}
              </div>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
