"use client";

import { useState } from "react";
import { formatDistance, formatDuration, formatKm, pluralRu } from "@/lib/format";
import type { LngLat } from "@/lib/geo";
import { ROUTE_PRESETS, type RoutePreset } from "@/lib/presets";
import { QUALITY_TIERS, scoreToTier, TIER_META, type QualityTier } from "@/lib/quality";
import type { RouteMode, RouteSuccess } from "@/lib/routing/types";

export interface RouteErrorState {
  message: string;
  suggestion?: string;
  code?: string;
}

interface ControlPanelProps {
  visibleTiers: Record<QualityTier, boolean>;
  onToggleTier: (tier: QualityTier) => void;
  tierCounts: Record<QualityTier, number>;
  totalSegments: number;
  roadsLoading: boolean;
  roadsError: string | null;

  pointA: LngLat | null;
  pointB: LngLat | null;
  picking: "A" | "B" | null;
  onStartPick: (which: "A" | "B") => void;
  onSwapPoints: () => void;
  onClearRoute: () => void;
  onApplyPreset: (preset: RoutePreset) => void;
  activePresetId: string | null;

  mode: RouteMode;
  onModeChange: (m: RouteMode) => void;
  strict: boolean;
  onStrictChange: (v: boolean) => void;

  routeData: Omit<RouteSuccess, "ok"> | null;
  routeLoading: boolean;
  routeError: RouteErrorState | null;
  onRelaxStrict: () => void;
}

const MODE_OPTIONS: { id: RouteMode; title: string; subtitle: string }[] = [
  { id: "good_and_above", title: "Бережный (Зелёные + Жёлтые)", subtitle: "Объезжает ямы и плохие участки" },
  { id: "green_only", title: "Только идеальные (Зелёные)", subtitle: "Максимум комфорта для подвески" },
  { id: "shortest", title: "Кратчайший (Любые дороги)", subtitle: "Минимальная дистанция без учёта ям" },
];

function formatPointCoords(p: LngLat): string {
  return `${p[1].toFixed(4)}, ${p[0].toFixed(4)}`;
}

export default function ControlPanel({
  visibleTiers,
  onToggleTier,
  tierCounts,
  totalSegments,
  roadsLoading,
  roadsError,
  pointA,
  pointB,
  picking,
  onStartPick,
  onSwapPoints,
  onClearRoute,
  onApplyPreset,
  activePresetId,
  mode,
  onModeChange,
  strict,
  onStrictChange,
  routeData,
  routeLoading,
  routeError,
  onRelaxStrict,
}: ControlPanelProps) {
  const [mobileExpanded, setMobileExpanded] = useState(true);

  const statusText =
    picking === "A"
      ? "Кликните на карту для точки А"
      : picking === "B"
        ? "Кликните на карту для точки Б"
        : pointA && pointB
          ? "Кликните по улице для оценки или перетащите маркеры А/Б"
          : "Выберите точки на карте или готовый маршрут";

  const summary = routeData?.summary;
  const comparison = routeData?.comparison;
  const qualityBadgeTier = summary ? scoreToTier(summary.avgQuality) : null;

  return (
    <aside
      className={`fixed z-10 flex flex-col border border-zinc-200/80 bg-white/95 shadow-xl backdrop-blur-md transition-all md:left-4 md:top-4 md:bottom-4 md:w-[372px] md:max-h-[calc(100dvh-2rem)] md:rounded-2xl inset-x-2 bottom-2 rounded-2xl ${
        mobileExpanded ? "max-h-[76dvh]" : "max-h-[60px]"
      }`}
    >
      {/* Мобильная шапка-шторка */}
      <button
        type="button"
        onClick={() => setMobileExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left md:hidden"
        aria-expanded={mobileExpanded}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <RoadLogo />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-zinc-900">Open Road · Уральск</div>
            <div className="truncate text-[11px] text-zinc-500">
              {summary
                ? `${formatKm(summary.distanceKm)} км · ${formatDuration(summary.durationMin)} · качество ${summary.avgQuality}%`
                : statusText}
            </div>
          </div>
        </div>
        <span className="ml-2 shrink-0 rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700">
          {mobileExpanded ? "Свернуть" : "Открыть"}
        </span>
      </button>

      {/* Десктопная шапка */}
      <div className="hidden items-center gap-3 border-b border-zinc-100 px-4 py-3.5 md:flex">
        <RoadLogo />
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold leading-tight text-zinc-900">Open Road · Уральск</h1>
          <p className="mt-0.5 text-xs text-zinc-500">Карта качества дорог и бережная маршрутизация</p>
        </div>
      </div>

      {/* Прокручиваемое содержимое */}
      <div className={`flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-1 md:pt-3.5 ${mobileExpanded ? "block" : "hidden md:block"}`}>
        {roadsError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {roadsError}
          </div>
        )}

        {!roadsLoading && !roadsError && totalSegments === 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <div className="font-semibold">База дорог пока пуста</div>
            <p className="mt-1 text-amber-800">Загрузите улицы Уральска из OpenStreetMap:</p>
            <code className="mt-1.5 block rounded bg-amber-100 px-2 py-1 font-mono text-[11px] text-amber-950">
              docker compose exec app npm run seed
            </code>
          </div>
        )}

        {/* Слои качества */}
        <section>
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Качество дорог</h2>
            <span className="text-[11px] text-zinc-400">
              {roadsLoading
                ? "Загрузка…"
                : `${totalSegments} ${pluralRu(totalSegments, "участок", "участка", "участков")}`}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {QUALITY_TIERS.map((tier) => {
              const meta = TIER_META[tier];
              const active = visibleTiers[tier];
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => onToggleTier(tier)}
                  className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left transition ${
                    active
                      ? "border-zinc-200 bg-white shadow-2xs hover:border-zinc-300"
                      : "border-zinc-100 bg-zinc-50 opacity-50 hover:opacity-75"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white shadow-2xs"
                      style={{ backgroundColor: meta.color }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-zinc-800">{meta.short}</div>
                      <div className="text-[10px] text-zinc-500">{meta.range}</div>
                    </div>
                  </div>
                  <span className="ml-1 shrink-0 text-[11px] font-medium tabular-nums text-zinc-500">
                    {tierCounts[tier]}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Конструктор маршрута */}
        <section className="space-y-2.5 border-t border-zinc-100 pt-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Маршрут</h2>
            {(pointA || pointB) && (
              <button
                type="button"
                onClick={onClearRoute}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-900"
              >
                Сбросить
              </button>
            )}
          </div>

          <div className="rounded-xl bg-zinc-50 px-2.5 py-1.5 text-[11px] text-zinc-600 border border-zinc-200/60">
            {statusText}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex-1 space-y-1.5">
              <button
                type="button"
                onClick={() => onStartPick("A")}
                className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                  picking === "A"
                    ? "border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20"
                    : "border-zinc-200 bg-white hover:border-zinc-300"
                }`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                  А
                </span>
                <span className="truncate font-medium text-zinc-700">
                  {pointA ? formatPointCoords(pointA) : "Указать точку А на карте"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onStartPick("B")}
                className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                  picking === "B"
                    ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20"
                    : "border-zinc-200 bg-white hover:border-zinc-300"
                }`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-bold text-white">
                  Б
                </span>
                <span className="truncate font-medium text-zinc-700">
                  {pointB ? formatPointCoords(pointB) : "Указать точку Б на карте"}
                </span>
              </button>
            </div>

            {pointA && pointB && (
              <button
                type="button"
                onClick={onSwapPoints}
                title="Поменять А и Б местами"
                className="flex h-10 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-sm text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              >
                ⇅
              </button>
            )}
          </div>

          {/* Быстрые пресеты */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-zinc-500">Быстрые маршруты по Уральску</div>
            <div className="flex flex-wrap gap-1.5">
              {ROUTE_PRESETS.map((preset) => {
                const active = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyPreset(preset)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                      active
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                    }`}
                  >
                    {preset.title}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Режим маршрута */}
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] font-medium text-zinc-500">Режим построения</div>
            {MODE_OPTIONS.map((opt) => {
              const selected = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onModeChange(opt.id)}
                  className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                    selected
                      ? "border-zinc-900 bg-zinc-900/[0.03]"
                      : "border-zinc-200 bg-white hover:border-zinc-300"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      selected ? "border-zinc-900" : "border-zinc-300"
                    }`}
                  >
                    {selected && <span className="h-2 w-2 rounded-full bg-zinc-900" />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900">{opt.title}</div>
                    <div className="text-[11px] text-zinc-500">{opt.subtitle}</div>
                  </div>
                </button>
              );
            })}

            {mode !== "shortest" && (
              <label className="flex cursor-pointer items-center gap-2 px-1 pt-1 text-xs text-zinc-600">
                <input
                  type="checkbox"
                  checked={strict}
                  onChange={(e) => onStrictChange(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-zinc-300 accent-zinc-900"
                />
                <span>Строгий режим (без плохих дорог)</span>
              </label>
            )}
          </div>
        </section>

        {/* Результат маршрута */}
        {(routeLoading || routeError || summary) && (
          <section className="border-t border-zinc-100 pt-3">
            {routeLoading && (
              <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-3 text-xs font-medium text-zinc-600">
                <span className="or-pulse h-2 w-2 rounded-full bg-emerald-600" />
                Строим маршрут с учётом покрытия…
              </div>
            )}

            {!routeLoading && routeError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <div className="font-semibold">{routeError.message}</div>
                {routeError.suggestion && <p className="mt-1 text-red-700">{routeError.suggestion}</p>}
                {routeError.code === "NO_STRICT_ROUTE" && (
                  <button
                    type="button"
                    onClick={onRelaxStrict}
                    className="mt-2 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    Попробовать мягкий объезд
                  </button>
                )}
              </div>
            )}

            {!routeLoading && !routeError && summary && qualityBadgeTier && (
              <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-base font-bold text-zinc-900">
                      {formatKm(summary.distanceKm)} км{" "}
                      <span className="text-xs font-medium text-zinc-500">· ~{formatDuration(summary.durationMin)}</span>
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {summary.segmentsCount}{" "}
                      {pluralRu(summary.segmentsCount, "участок", "участка", "участков")}
                    </div>
                  </div>
                  <div
                    className="rounded-xl px-2.5 py-1 text-right text-white"
                    style={{ backgroundColor: TIER_META[qualityBadgeTier].color }}
                  >
                    <div className="text-[10px] opacity-90">Качество</div>
                    <div className="text-sm font-bold leading-tight">{summary.avgQuality}%</div>
                  </div>
                </div>

                {/* Полоса распределения покрытия */}
                <div>
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-zinc-200">
                    {QUALITY_TIERS.map((tier) => {
                      const pct = summary.breakdown[tier].percent;
                      if (pct <= 0) return null;
                      return (
                        <div
                          key={tier}
                          style={{ width: `${pct}%`, backgroundColor: TIER_META[tier].color }}
                          title={`${TIER_META[tier].short}: ${pct}% (${formatDistance(summary.breakdown[tier].meters)})`}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-600">
                    {QUALITY_TIERS.map((tier) => {
                      const item = summary.breakdown[tier];
                      if (item.meters <= 0) return null;
                      return (
                        <span key={tier} className="flex items-center gap-1">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: TIER_META[tier].color }}
                          />
                          <span>
                            {Math.round(item.percent)}% ({formatDistance(item.meters)})
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>

                {summary.usedFallbackBadRoads && summary.fallbackNote && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                    {summary.fallbackNote}
                  </div>
                )}

                {comparison && (
                  <div className="rounded-lg border border-zinc-200/80 bg-white px-2.5 py-2 text-xs text-zinc-700">
                    {comparison.sameAsShortest ? (
                      <span className="text-emerald-700 font-medium">
                        Совпадает с кратчайшим маршрутом — покрытие на прямом пути уже хорошее.
                      </span>
                    ) : (
                      <span>
                        {comparison.extraKm > 0 ? `+${formatKm(comparison.extraKm)} км` : "Без удлинения"}
                        {comparison.badAvoidedMeters > 0
                          ? `, зато объехали ${formatDistance(comparison.badAvoidedMeters)} плохих дорог`
                          : ""}
                        {comparison.qualityGain > 0 ? ` — качество +${comparison.qualityGain}%` : ""}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

function RoadLogo() {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-green-500 to-green-700 shadow-sm">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
        <path d="M7 20L10 4M17 20L14 4" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M12 6v2.5M12 11.2v2.5M12 16.5V19" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}
