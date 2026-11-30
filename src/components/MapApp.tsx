"use client";

import maplibregl, { type ExpressionSpecification, type FilterSpecification, type GeoJSONSource } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LngLat } from "@/lib/geo";
import { MAP_CENTER, MAP_STYLE_URL, MAP_ZOOM, type RoutePreset } from "@/lib/presets";
import { QUALITY_TIERS, TIER_META, type QualityTier } from "@/lib/quality";
import type { RoadFeature, RoadFeatureCollection, RoadFeatureProperties } from "@/lib/roads";
import type { RouteMode, RouteSuccess } from "@/lib/routing/types";
import ControlPanel, { type RouteErrorState } from "./ControlPanel";
import SegmentPopup, { type SegmentUpdateResult } from "./SegmentPopup";

const TIER_COLOR_EXPR: ExpressionSpecification = [
  "match",
  ["get", "qualityTier"],
  "EXCELLENT",
  TIER_META.EXCELLENT.color,
  "GOOD",
  TIER_META.GOOD.color,
  "POOR",
  TIER_META.POOR.color,
  "CRITICAL",
  TIER_META.CRITICAL.color,
  "#94a3b8",
];

const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function createPinElement(label: "А" | "Б", fill: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "or-pin";
  el.innerHTML = `<svg width="34" height="44" viewBox="0 0 34 44" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M17 1C8.163 1 1 8.163 1 17c0 10.8 13.75 24.45 15.27 25.93a1.05 1.05 0 0 0 1.46 0C19.25 41.45 33 27.8 33 17 33 8.163 25.837 1 17 1Z" fill="${fill}" stroke="#ffffff" stroke-width="2.5"/>
    <text x="17" y="21.5" text-anchor="middle" fill="#ffffff" font-family="Inter,system-ui,sans-serif" font-size="14" font-weight="700">${label}</text>
  </svg>`;
  return el;
}

function buildTierFilter(visibleTiers: Record<QualityTier, boolean>): FilterSpecification {
  const active = QUALITY_TIERS.filter((t) => visibleTiers[t]);
  if (active.length === 0) return ["==", ["get", "id"], ""];
  return ["in", ["get", "qualityTier"], ["literal", active]];
}

function routeToGeoJson(routeData: Omit<RouteSuccess, "ok"> | null): GeoJSON.FeatureCollection {
  if (!routeData) return EMPTY_FC;
  return {
    type: "FeatureCollection",
    features: routeData.segments.map((seg, idx) => ({
      type: "Feature",
      id: `${seg.id}:${idx}`,
      properties: {
        id: seg.id,
        qualityTier: seg.qualityTier,
        qualityScore: seg.qualityScore,
      },
      geometry: { type: "LineString", coordinates: seg.coordinates },
    })),
  };
}

export default function MapApp() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapLoadedRef = useRef(false);

  const [roadsData, setRoadsData] = useState<RoadFeatureCollection | null>(null);
  const roadsRef = useRef<RoadFeatureCollection | null>(null);
  const [roadsLoading, setRoadsLoading] = useState(true);
  const [roadsError, setRoadsError] = useState<string | null>(null);
  const [roadsVersion, setRoadsVersion] = useState(0);

  const [visibleTiers, setVisibleTiers] = useState<Record<QualityTier, boolean>>({
    EXCELLENT: true,
    GOOD: true,
    POOR: true,
    CRITICAL: true,
  });

  const [pointA, setPointA] = useState<LngLat | null>(null);
  const [pointB, setPointB] = useState<LngLat | null>(null);
  const [picking, setPicking] = useState<"A" | "B" | null>("A");
  const pickingRef = useRef<"A" | "B" | null>("A");
  const pointBRef = useRef<LngLat | null>(null);

  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [mode, setMode] = useState<RouteMode>("good_and_above");
  const [strict, setStrict] = useState(false);

  const [routeData, setRouteData] = useState<Omit<RouteSuccess, "ok"> | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<RouteErrorState | null>(null);

  const [selectedSegment, setSelectedSegment] = useState<{
    props: RoadFeatureProperties;
    lngLat: LngLat;
  } | null>(null);
  const popupContainerRef = useRef<HTMLDivElement | null>(null);
  const segmentPopupRef = useRef<maplibregl.Popup | null>(null);
  const hoverPopupRef = useRef<maplibregl.Popup | null>(null);

  const markerARef = useRef<maplibregl.Marker | null>(null);
  const markerBRef = useRef<maplibregl.Marker | null>(null);

  useEffect(() => {
    pickingRef.current = picking;
  }, [picking]);

  useEffect(() => {
    pointBRef.current = pointB;
  }, [pointB]);

  // Загрузка дорожного графа
  useEffect(() => {
    const controller = new AbortController();
    setRoadsLoading(true);
    setRoadsError(null);
    fetch("/api/roads", { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(err?.message ?? "Не удалось загрузить дороги");
        }
        return (await res.json()) as RoadFeatureCollection;
      })
      .then((fc) => {
        roadsRef.current = fc;
        setRoadsData(fc);
        if (mapLoadedRef.current && mapRef.current) {
          const src = mapRef.current.getSource("roads") as GeoJSONSource | undefined;
          src?.setData(fc);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setRoadsError(err instanceof Error ? err.message : "Ошибка загрузки карты дорог");
      })
      .finally(() => {
        if (!controller.signal.aborted) setRoadsLoading(false);
      });
    return () => controller.abort();
  }, []);

  // Статистика по категориям для легенды
  const { tierCounts, totalSegments } = useMemo(() => {
    const counts: Record<QualityTier, number> = { EXCELLENT: 0, GOOD: 0, POOR: 0, CRITICAL: 0 };
    const features = roadsData?.features ?? [];
    for (const f of features) {
      counts[f.properties.qualityTier] = (counts[f.properties.qualityTier] ?? 0) + 1;
    }
    return { tierCounts: counts, totalSegments: features.length };
  }, [roadsData]);

  // Инициализация MapLibre
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    if (!popupContainerRef.current) {
      popupContainerRef.current = document.createElement("div");
    }

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: MAP_CENTER,
      zoom: MAP_ZOOM,
      attributionControl: false,
    });
    mapRef.current = map;

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    const hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      className: "or-tooltip",
      offset: 12,
    });
    hoverPopupRef.current = hoverPopup;

    map.on("load", () => {
      mapLoadedRef.current = true;

      map.addSource("roads", {
        type: "geojson",
        data: roadsRef.current ?? EMPTY_FC,
        promoteId: "id",
      });

      map.addLayer({
        id: "roads-casing",
        type: "line",
        source: "roads",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            10,
            ["match", ["get", "highwayType"], ["trunk", "primary"], 4.5, 3],
            14,
            ["match", ["get", "highwayType"], ["trunk", "primary"], 9.5, 6.5],
            17,
            ["match", ["get", "highwayType"], ["trunk", "primary"], 15, 11],
          ],
          "line-opacity": 0.9,
        },
      });

      map.addLayer({
        id: "roads-line",
        type: "line",
        source: "roads",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": TIER_COLOR_EXPR,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            10,
            ["match", ["get", "highwayType"], ["trunk", "primary"], 2.6, 1.6],
            14,
            ["match", ["get", "highwayType"], ["trunk", "primary"], 6.2, 4.2],
            17,
            ["match", ["get", "highwayType"], ["trunk", "primary"], 10.5, 7.5],
          ],
          "line-opacity": 0.95,
        },
      });

      map.addLayer({
        id: "roads-hit",
        type: "line",
        source: "roads",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#000000",
          "line-width": 14,
          "line-opacity": 0,
        },
      });

      map.addSource("route", { type: "geojson", data: EMPTY_FC });

      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#1d4ed8",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 8, 14, 13, 17, 18],
          "line-opacity": 0.3,
        },
      });

      map.addLayer({
        id: "route-halo",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 6.2, 14, 10.5, 17, 14.5],
          "line-opacity": 0.96,
        },
      });

      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": TIER_COLOR_EXPR,
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 14, 7, 17, 10],
          "line-opacity": 1,
        },
      });

      // Наведение на участок дороги
      map.on("mousemove", "roads-hit", (e) => {
        if (pickingRef.current) {
          map.getCanvas().style.cursor = "crosshair";
          hoverPopup.remove();
          return;
        }
        const feature = e.features?.[0];
        if (!feature || !feature.properties) return;
        const props = feature.properties as unknown as RoadFeatureProperties;
        const meta = TIER_META[props.qualityTier];
        if (!meta) return;
        map.getCanvas().style.cursor = "pointer";
        hoverPopup
          .setLngLat(e.lngLat)
          .setHTML(
            `<div class="or-tip-title">${escapeHtml(props.name)}</div>` +
              `<div class="or-tip-sub"><span class="or-tip-dot" style="background:${meta.color}"></span>` +
              `<span>${props.qualityScore}% · ${escapeHtml(meta.label)}</span></div>`,
          )
          .addTo(map);
      });

      map.on("mouseleave", "roads-hit", () => {
        map.getCanvas().style.cursor = pickingRef.current ? "crosshair" : "";
        hoverPopup.remove();
      });

      // Клик по карте: выбор А/Б или открытие попапа оценки улицы
      map.on("click", (e) => {
        const modePick = pickingRef.current;
        if (modePick === "A") {
          const coords: LngLat = [e.lngLat.lng, e.lngLat.lat];
          setPointA(coords);
          setActivePresetId(null);
          setSelectedSegment(null);
          setPicking(pointBRef.current ? null : "B");
          return;
        }
        if (modePick === "B") {
          const coords: LngLat = [e.lngLat.lng, e.lngLat.lat];
          setPointB(coords);
          setActivePresetId(null);
          setSelectedSegment(null);
          setPicking(null);
          return;
        }

        const hits = map.queryRenderedFeatures(e.point, { layers: ["roads-hit"] });
        if (hits.length > 0 && hits[0].properties) {
          const raw = hits[0].properties as unknown as RoadFeatureProperties;
          const exact = roadsRef.current?.features.find((f) => f.properties.id === raw.id)?.properties ?? raw;
          setSelectedSegment({ props: exact, lngLat: [e.lngLat.lng, e.lngLat.lat] });
        } else {
          setSelectedSegment(null);
        }
      });
    });

    return () => {
      mapLoadedRef.current = false;
      hoverPopup.remove();
      segmentPopupRef.current?.remove();
      markerARef.current?.remove();
      markerBRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Курсор при выборе точки А/Б
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = picking ? "crosshair" : "";
    if (picking) hoverPopupRef.current?.remove();
  }, [picking]);

  // Фильтрация видимых слоёв качества
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    const filter = buildTierFilter(visibleTiers);
    for (const layer of ["roads-casing", "roads-line", "roads-hit"]) {
      if (map.getLayer(layer)) map.setFilter(layer, filter);
    }
  }, [visibleTiers]);

  // Прозрачность фоновой дорожной сети, когда построен маршрут
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    if (map.getLayer("roads-line")) {
      map.setPaintProperty("roads-line", "line-opacity", routeData ? 0.5 : 0.95);
    }
    if (map.getLayer("roads-casing")) {
      map.setPaintProperty("roads-casing", "line-opacity", routeData ? 0.6 : 0.9);
    }
  }, [routeData]);

  // Синхронизация перетаскиваемых маркеров А и Б
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (pointA) {
      if (!markerARef.current) {
        const marker = new maplibregl.Marker({
          element: createPinElement("А", "#16a34a"),
          anchor: "bottom",
          draggable: true,
        })
          .setLngLat(pointA)
          .addTo(map);
        marker.on("dragend", () => {
          const ll = marker.getLngLat();
          setActivePresetId(null);
          setPointA([ll.lng, ll.lat]);
        });
        markerARef.current = marker;
      } else {
        markerARef.current.setLngLat(pointA);
      }
    } else if (markerARef.current) {
      markerARef.current.remove();
      markerARef.current = null;
    }

    if (pointB) {
      if (!markerBRef.current) {
        const marker = new maplibregl.Marker({
          element: createPinElement("Б", "#18181b"),
          anchor: "bottom",
          draggable: true,
        })
          .setLngLat(pointB)
          .addTo(map);
        marker.on("dragend", () => {
          const ll = marker.getLngLat();
          setActivePresetId(null);
          setPointB([ll.lng, ll.lat]);
        });
        markerBRef.current = marker;
      } else {
        markerBRef.current.setLngLat(pointB);
      }
    } else if (markerBRef.current) {
      markerBRef.current.remove();
      markerBRef.current = null;
    }
  }, [pointA, pointB]);

  // Построение маршрута
  useEffect(() => {
    const map = mapRef.current;
    if (!pointA || !pointB) {
      setRouteData(null);
      setRouteError(null);
      setRouteLoading(false);
      if (map && mapLoadedRef.current) {
        (map.getSource("route") as GeoJSONSource | undefined)?.setData(EMPTY_FC);
      }
      return;
    }

    const controller = new AbortController();
    setRouteLoading(true);
    setRouteError(null);

    fetch("/api/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ start: pointA, end: pointB, mode, strict }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as
          | (Omit<RouteSuccess, "ok"> & { error?: string; message?: string; suggestion?: string })
          | null;
        if (!res.ok || !data || !data.route) {
          throw {
            code: data?.error,
            message: data?.message ?? "Не удалось построить маршрут",
            suggestion: data?.suggestion,
          } satisfies RouteErrorState;
        }
        return data;
      })
      .then((data) => {
        setRouteData(data);
        if (map && mapLoadedRef.current) {
          (map.getSource("route") as GeoJSONSource | undefined)?.setData(routeToGeoJson(data));
          const coords = data.route.geometry.coordinates;
          if (coords.length >= 2) {
            const bounds = new maplibregl.LngLatBounds(coords[0] as [number, number], coords[0] as [number, number]);
            for (const c of coords) bounds.extend(c as [number, number]);
            const isDesktop = window.innerWidth >= 768;
            map.fitBounds(bounds, {
              padding: isDesktop
                ? { top: 60, right: 60, bottom: 60, left: 430 }
                : { top: 50, right: 40, bottom: 260, left: 40 },
              maxZoom: 15,
              duration: 500,
            });
          }
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setRouteData(null);
        if (map && mapLoadedRef.current) {
          (map.getSource("route") as GeoJSONSource | undefined)?.setData(EMPTY_FC);
        }
        if (err && typeof err === "object" && "message" in err) {
          setRouteError(err as RouteErrorState);
        } else {
          setRouteError({ message: "Ошибка при расчёте маршрута" });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRouteLoading(false);
      });

    return () => controller.abort();
  }, [pointA, pointB, mode, strict, roadsVersion]);

  // Попап редактирования оценки участка (React Portal внутри MapLibre Popup)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!selectedSegment) {
      segmentPopupRef.current?.remove();
      segmentPopupRef.current = null;
      return;
    }

    if (!popupContainerRef.current) {
      popupContainerRef.current = document.createElement("div");
    }
    if (!segmentPopupRef.current) {
      const popup = new maplibregl.Popup({
        className: "or-popup",
        maxWidth: "300px",
        offset: 12,
        closeOnClick: false,
      });
      popup.on("close", () => setSelectedSegment(null));
      segmentPopupRef.current = popup;
    }

    segmentPopupRef.current
      .setLngLat(selectedSegment.lngLat)
      .setDOMContent(popupContainerRef.current)
      .addTo(map);
  }, [selectedSegment]);

  const handleToggleTier = useCallback((tier: QualityTier) => {
    setVisibleTiers((prev) => ({ ...prev, [tier]: !prev[tier] }));
  }, []);

  const handleApplyPreset = useCallback((preset: RoutePreset) => {
    setActivePresetId(preset.id);
    setPointA(preset.a);
    setPointB(preset.b);
    setPicking(null);
    setSelectedSegment(null);
  }, []);

  const handleClearRoute = useCallback(() => {
    setPointA(null);
    setPointB(null);
    setActivePresetId(null);
    setPicking("A");
    setRouteData(null);
    setRouteError(null);
  }, []);

  const handleSwapPoints = useCallback(() => {
    setPointA(pointB);
    setPointB(pointA);
    setActivePresetId(null);
  }, [pointA, pointB]);

  const handleSegmentSaved = useCallback((updated: SegmentUpdateResult) => {
    if (roadsRef.current) {
      const nextFeatures: RoadFeature[] = roadsRef.current.features.map((f) =>
        f.properties.id === updated.id
          ? {
              ...f,
              properties: {
                ...f.properties,
                qualityScore: updated.qualityScore,
                qualityTier: updated.qualityTier,
                surfaceNote: updated.surfaceNote,
              },
            }
          : f,
      );
      const nextFc: RoadFeatureCollection = { type: "FeatureCollection", features: nextFeatures };
      roadsRef.current = nextFc;
      setRoadsData(nextFc);
      const src = mapRef.current?.getSource("roads") as GeoJSONSource | undefined;
      src?.setData(nextFc);
    }
    setRoadsVersion((v) => v + 1);
    setSelectedSegment(null);
  }, []);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      <ControlPanel
        visibleTiers={visibleTiers}
        onToggleTier={handleToggleTier}
        tierCounts={tierCounts}
        totalSegments={totalSegments}
        roadsLoading={roadsLoading}
        roadsError={roadsError}
        pointA={pointA}
        pointB={pointB}
        picking={picking}
        onStartPick={(which) => setPicking((cur) => (cur === which ? null : which))}
        onSwapPoints={handleSwapPoints}
        onClearRoute={handleClearRoute}
        onApplyPreset={handleApplyPreset}
        activePresetId={activePresetId}
        mode={mode}
        onModeChange={setMode}
        strict={strict}
        onStrictChange={setStrict}
        routeData={routeData}
        routeLoading={routeLoading}
        routeError={routeError}
        onRelaxStrict={() => setStrict(false)}
      />

      {selectedSegment &&
        popupContainerRef.current &&
        createPortal(
          <SegmentPopup
            key={selectedSegment.props.id}
            segment={selectedSegment.props}
            onSaved={handleSegmentSaved}
            onClose={() => setSelectedSegment(null)}
          />,
          popupContainerRef.current,
        )}
    </div>
  );
}
