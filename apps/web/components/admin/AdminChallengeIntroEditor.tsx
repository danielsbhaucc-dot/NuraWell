'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Mic, Save } from 'lucide-react';
import type { ChallengeIntroLine } from '@/lib/module-api/journey/lib-challenge-content';

export function AdminChallengeIntroEditor() {
  const [lines, setLines] = useState<ChallengeIntroLine[]>([]);
  const [ttsText, setTtsText] = useState('');
  const [ttsUrl, setTtsUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/challenge/intro', { credentials: 'include' });
      const data = await res.json();
      setLines(data.lines ?? []);
      setTtsUrl(data.tts_url ?? null);
      setTtsText(data.tts_text ?? '');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveLines = async () => {
    setSaving(true);
    try {
      await fetch('/api/v1/admin/challenge/intro', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines }),
      });
    } finally {
      setSaving(false);
    }
  };

  const syncTts = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/v1/admin/challenge/intro', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sync_tts: true, tts_text: ttsText }),
      });
      const data = await res.json();
      if (data.tts_url) setTtsUrl(data.tts_url);
    } finally {
      setSyncing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-8 w-8 animate-spin text-iris-500" />
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-hairline/60 bg-background-card/70 p-5 shadow-xs backdrop-blur-md sm:p-6">
      <h2 className="mb-4 text-lg font-bold text-ink">טקסט פתיחה + ElevenLabs</h2>
      <p className="mb-4 text-sm text-ink-soft">
        שורות הפתיחה אחרי השיר. השתמש ב-{'{firstName}'} לשם פרטי.
      </p>

      <div className="space-y-3">
        {lines.map((line, i) => (
          <div key={i} className="flex gap-2">
            <input
              value={line.text}
              onChange={(e) => {
                const next = [...lines];
                next[i] = { ...line, text: e.target.value };
                setLines(next);
              }}
              className="min-h-11 flex-1 rounded-xl border border-hairline px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-1 text-xs text-ink-faint">
              <input
                type="checkbox"
                checked={Boolean(line.emphasis)}
                onChange={(e) => {
                  const next = [...lines];
                  next[i] = { ...line, emphasis: e.target.checked };
                  setLines(next);
                }}
              />
              הדגשה
            </label>
          </div>
        ))}
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={saveLines}
        className="mt-4 inline-flex items-center gap-1 rounded-xl bg-primary-700 px-4 py-2 text-sm font-semibold text-on-dark"
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        שמור שורות
      </button>

      <hr className="my-6 border-hairline" />

      <label className="mb-2 block text-sm font-semibold text-ink-soft">תמלול ElevenLabs (Liam)</label>
      <textarea
        value={ttsText}
        onChange={(e) => setTtsText(e.target.value)}
        rows={5}
        className="w-full rounded-xl border border-hairline px-3 py-2 text-sm"
        placeholder="היי, נעים להכיר — אני אלמוג!..."
      />
      <button
        type="button"
        disabled={syncing || !ttsText.trim()}
        onClick={syncTts}
        className="mt-3 inline-flex items-center gap-1 rounded-xl bg-iris-600 px-4 py-2 text-sm font-semibold text-gc disabled:opacity-50"
      >
        {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
        {syncing ? 'מתחבר ל-ElevenLabs...' : 'יצירת תמלול'}
      </button>
      {ttsUrl ? (
        <audio controls src={ttsUrl} className="mt-4 w-full" preload="none" />
      ) : null}
    </div>
  );
}
