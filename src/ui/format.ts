import { formatNumber, t } from '../i18n/i18n';

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

/** Mission elapsed time: MM:SS, HH:MM:SS, or "2 g 03:14:15" once past a day. */
export function formatMet(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const hms = `${pad2(h)}:${pad2(m)}:${pad2(s % 60)}`;
  if (d > 0) return `${t('time.days', { d })} ${hms}`;
  return h > 0 ? hms : `${pad2(m)}:${pad2(s % 60)}`;
}

/** Distance with a sensible unit (m below 10 km, km above). */
export function formatDistance(m: number): string {
  if (Math.abs(m) < 10_000) return `${formatNumber(m, 0)} m`;
  return `${formatNumber(m / 1000, m < 1e6 ? 1 : 0)} km`;
}

/** Duration like "2 g 05:10:00" or "12:30" (for ETA and countdowns). */
export function formatDuration(seconds: number): string {
  return formatMet(seconds);
}

export function formatSpeed(ms: number): string {
  return `${formatNumber(ms, 0)} m/s`;
}

export function formatMass(kg: number): string {
  return kg >= 10_000 ? `${formatNumber(kg / 1000, 1)} t` : `${formatNumber(kg, 0)} kg`;
}
