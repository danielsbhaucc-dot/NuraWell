'use client';

import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Brain,
  FileUp,
  Footprints,
  Globe,
  Library,
  ListOrdered,
  Map,
  Music,
  Plus,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { OpsGroup, OpsRow } from '@/components/admin/ios/OpsGroup';
import type { ContentCounts, PubCount } from './load-content-counts';

function n(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : v.toLocaleString('he-IL');
}

function pubLabel(c: PubCount | null): string {
  if (!c) return '—';
  return `${n(c.published)} באוויר, ${n(c.draft)} טיוטות`;
}

function Count({ children }: { children: string }) {
  return (
    <span className="shrink-0 text-xs font-semibold tabular-nums text-ink-soft max-sm:max-w-20 max-sm:text-end">{children}</span>
  );
}

export function ContentHubView({ counts }: { counts: ContentCounts }) {
  const pathname = usePathname() ?? '';
  const opsBase = pathname.startsWith('/ops') ? '/ops' : '';
  const to = (p: string) => `${opsBase}${p}`;

  return (
    <div className="space-y-8">
      <OpsPageHeader
        icon={Library}
        title="מרכז התוכן"
        description="כל סוגי התוכן במקום אחד: איפה כל דבר נערך, כמה יש וכמה כבר פורסם."
      />

      <OpsGroup
        title="שיעורי המסע"
        footer="כל שיעור חדש נשמר כטיוטה. משתמשים רואים רק שיעורים מפורסמים. מפרסמים מתוך רשימת השיעורים או בתוך עורך השיעור."
      >
        <OpsRow href={to('/journey/import')} icon={FileUp} title="ייבוא הרבה שיעורים מקובץ" desc="מדביקים או מעלים קובץ, בודקים תצוגה מקדימה, ושומרים כטיוטות" />
        <OpsRow
          href={to('/journey/lessons')}
          icon={ListOrdered}
          title="רשימת שיעורים: פרסום וסדר"
          desc="פרסום והסתרה של כמה שיעורים יחד, שינוי סדר ותצוגה מקדימה"
          trailing={<Count>{pubLabel(counts.steps)}</Count>}
        />
        <OpsRow
          href={to('/journey')}
          icon={Map}
          title="מסע ותחנות"
          desc="תחנות, תמונות רקע ויצירת מסע עם AI"
          trailing={<Count>{`${n(counts.stations)} תחנות`}</Count>}
        />
        <OpsRow href={to('/steps/new')} icon={Plus} title="שיעור חדש, אחד" desc="עורך מלא: וידאו, שאלות, משחק, התחייבות, משימות, מחקרים" />
        <OpsRow
          href={to('/audio')}
          icon={Music}
          title="מוזיקת רקע לשיעורים"
          desc="פלייליסטים שמתנגנים בזמן שיעור"
          trailing={<Count>{pubLabel(counts.playlists)}</Count>}
        />
      </OpsGroup>

      <OpsGroup title="מדריכים וקורסים" footer="מדריך הוא קורס נפרד מהמסע, עם שיעורים משלו. אפשר להסתיר אותו או לפתוח אותו רק למשתמשים מסוימים.">
        <OpsRow
          href={to('/guides')}
          icon={BookOpen}
          title="מדריכים"
          desc={`שיעורים במדריכים: ${pubLabel(counts.guideLessons)}`}
          trailing={<Count>{pubLabel(counts.guides)}</Count>}
        />
      </OpsGroup>

      <OpsGroup title="אתגר 14 יום">
        <OpsRow
          href={to('/challenge')}
          icon={Trophy}
          title="תוכן האתגר"
          desc="פתיח, שיעור, משימות יומיות וחלון אכילה"
          trailing={
            <Count>{counts.challengeTasks ? `${n(counts.challengeTasks.active)} משימות פעילות` : '—'}</Count>
          }
        />
      </OpsGroup>

      <OpsGroup title="הידע של אלמוג" footer="מה שאלמוג יודע בשיחות. מחקרים מתוך שיעורים ומדריכים מתווספים לכאן אוטומטית בשמירה.">
        <OpsRow
          href={to('/system-rag-ingest')}
          icon={Brain}
          title="ניהול ידע ועקרונות"
          desc="מסמכים, עקרונות ומחקרים"
          trailing={<Count>{`${n(counts.knowledge)} מסמכים`}</Count>}
        />
        <OpsRow href={to('/mentors')} icon={Sparkles} title="מנטורים" desc="דמות, קול והגדרות של אלמוג ודולב" />
      </OpsGroup>

      <OpsGroup
        title="אתר ומדיה"
        footer={`ספריית המדיה (${n(counts.media)} קבצים) נפתחת מהכפתור "ספריית מדיה" בתחתית התפריט הצדדי, ומכל שדה וידאו או תמונה בעורכים.`}
      >
        <OpsRow href={to('/site-settings')} icon={Globe} title="הגדרות אתר" desc="מסך ״בקרוב״, שיר ומילים, רקעים להרשמה, להתחברות ולצ׳אט" />
        <OpsRow href={to('/journey')} icon={Footprints} title="תמונות רקע לתחנות" desc="בתוך מסע ותחנות: לוחצים על תחנה ובוחרים בלשונית תמונת רקע" />
      </OpsGroup>
    </div>
  );
}
