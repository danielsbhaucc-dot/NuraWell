'use client';

import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Loader2, Users } from 'lucide-react';

type Stats = {
  enrollments: number;
  waiting: number;
  active: number;
  completed: number;
  dropped: number;
  success_events: number;
  task_completions: number;
  completion_rate_pct: number;
};

export function AdminChallengeStatsPanel() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/challenge/stats', { credentials: 'include' });
      const data = await res.json();
      setStats(data.totals ?? null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-8 w-8 animate-spin text-iris-500" />
      </div>
    );
  }

  if (!stats) return null;

  const cards = [
    { label: 'הרשמות', value: stats.enrollments, icon: Users, color: 'text-iris-700' },
    { label: 'פעילים', value: stats.active, icon: BarChart3, color: 'text-primary-800' },
    { label: 'המתנה', value: stats.waiting, icon: Users, color: 'text-accent-800' },
    { label: 'סיימו', value: stats.completed, icon: BarChart3, color: 'text-secondary-800' },
  ];

  return (
    <div className="rounded-3xl border border-hairline/60 bg-background-card/70 p-5 shadow-xs backdrop-blur-md sm:p-6">
      <h2 className="mb-4 text-lg font-bold text-ink">אנליטיקס אתגר</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="border-s-2 border-s-hairline ps-3 py-1">
            <Icon className={`mb-2 h-5 w-5 ${color}`} />
            <div className="font-display text-2xl font-black text-ink">{value}</div>
            <div className="text-xs text-ink-soft">{label}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div className="border-s-4 border-s-primary-600 ps-3 py-1">
          <span className="text-ink-soft">אחוז סיום</span>
          <div className="font-bold text-primary-800">{stats.completion_rate_pct}%</div>
        </div>
        <div className="border-s-4 border-s-iris-600 ps-3 py-1">
          <span className="text-ink-soft">הצלחות</span>
          <div className="font-bold text-iris-800">{stats.success_events}</div>
        </div>
        <div className="border-s-4 border-s-secondary-600 ps-3 py-1">
          <span className="text-ink-soft">סימוני משימות</span>
          <div className="font-bold text-secondary-800">{stats.task_completions}</div>
        </div>
      </div>
    </div>
  );
}
