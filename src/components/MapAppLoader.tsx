"use client";

import dynamic from "next/dynamic";

/** MapLibre работает только в браузере — грузим карту без SSR. */
const MapApp = dynamic(() => import("./MapApp"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#eef0f3]">
      <div className="flex items-center gap-3 rounded-2xl bg-white px-5 py-3 text-sm font-medium text-zinc-600 shadow-lg">
        <span className="or-pulse h-2.5 w-2.5 rounded-full bg-green-600" />
        Загружаем карту Уральска…
      </div>
    </div>
  ),
});

export default function MapAppLoader() {
  return <MapApp />;
}
