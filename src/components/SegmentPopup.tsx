"use client";

import { useState, type CSSProperties, type FormEvent } from "react";
import { formatDistance } from "@/lib/format";
import { highwayLabel, QUALITY_TIERS, scoreToTier, TIER_META, type QualityTier } from "@/lib/quality";
import type { RoadFeatureProperties } from "@/lib/roads";

export interface SegmentUpdateResult {
  id: string;
  qualityScore: number;
  qualityTier: QualityTier;
  surfaceNote: string | null;
}

interface SegmentPopupProps {
  segment: RoadFeatureProperties;
  onSaved: (updated: SegmentUpdateResult) => void;
  onClose: () => void;
}

const TIER_PRESETS: Record<QualityTier, { score: number; title: string }> = {
  EXCELLENT: { score: 95, title: "Отличная" },
  GOOD: { score: 80, title: "Хорошая" },
  POOR: { score: 60, title: "Плохая" },
  CRITICAL: { score: 30, title: "Ямы" },
};

export default function SegmentPopup({ segment, onSaved, onClose }: SegmentPopupProps) {
  const [score, setScore] = useState<number>(segment.qualityScore);
  const [note, setNote] = useState<string>(segment.surfaceNote ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentMeta = TIER_META[segment.qualityTier];
  const draftTier = scoreToTier(score);
  const draftMeta = TIER_META[draftTier];

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/roads/${encodeURIComponent(segment.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qualityScore: score,
          surfaceNote: note.trim() ? note.trim() : null,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { segment?: SegmentUpdateResult; message?: string }
        | null;
      if (!res.ok || !data?.segment) {
        throw new Error(data?.message ?? "Не удалось сохранить оценку");
      }
      onSaved(data.segment);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка сети");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="w-[276px] bg-white p-3.5 text-zinc-900">
      <div className="pr-6">
        <div className="text-[14px] font-semibold leading-snug text-zinc-900">{segment.name}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
          <span>{highwayLabel(segment.highwayType)}</span>
          <span>·</span>
          <span>{formatDistance(segment.lengthMeters)}</span>
          {segment.oneway && (
            <>
              <span>·</span>
              <span>Одностор.</span>
            </>
          )}
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between rounded-xl bg-zinc-50 px-2.5 py-2 border border-zinc-200/70">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white shadow-sm"
            style={{ backgroundColor: currentMeta.color }}
          />
          <span className="truncate text-xs font-medium text-zinc-700">{currentMeta.label}</span>
        </div>
        <span
          className="ml-2 shrink-0 rounded-md px-1.5 py-0.5 text-xs font-bold text-white"
          style={{ backgroundColor: currentMeta.color }}
        >
          {segment.qualityScore}%
        </span>
      </div>

      {segment.surfaceNote && (
        <div className="mt-2 rounded-lg bg-amber-50/70 px-2.5 py-1.5 text-xs text-zinc-700 border border-amber-200/60">
          {segment.surfaceNote}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-3 border-t border-zinc-100 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-700">Обновить оценку</span>
          <span className="text-xs font-semibold" style={{ color: draftMeta.color }}>
            {score}% · {draftMeta.short}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-1">
          {QUALITY_TIERS.map((tier) => {
            const meta = TIER_META[tier];
            const preset = TIER_PRESETS[tier];
            const active = draftTier === tier;
            return (
              <button
                key={tier}
                type="button"
                onClick={() => setScore(preset.score)}
                className={`flex flex-col items-center rounded-lg border px-1 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? "border-zinc-900 bg-zinc-900/5 text-zinc-900"
                    : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: meta.color }} />
                <span className="mt-1 leading-none">{preset.title}</span>
              </button>
            );
          })}
        </div>

        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={score}
          onChange={(e) => setScore(Number(e.target.value))}
          style={{ "--or-accent": draftMeta.color } as CSSProperties}
          className="or-range mt-2.5 h-1.5 w-full cursor-pointer"
          aria-label="Оценка качества дороги"
        />

        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          placeholder="Новый асфальт, ямы, колейность…"
          className="mt-2 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none"
        />

        {error && <div className="mt-2 text-xs text-red-600">{error}</div>}

        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-xl bg-zinc-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            {saving ? "Сохраняю…" : "Сохранить оценку"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-200 px-2.5 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
          >
            Закрыть
          </button>
        </div>
      </form>
    </div>
  );
}
