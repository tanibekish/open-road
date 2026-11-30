export function formatDistance(meters: number): string {
  const m = Math.abs(meters);
  if (m >= 1000) return `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km`;
  return `${Math.round(m)} m`;
}

export function formatKm(km: number, digits = 1): string {
  return km.toFixed(digits);
}

export function formatDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function pluralEn(n: number, singular: string, plural = `${singular}s`): string {
  return n === 1 ? singular : plural;
}
