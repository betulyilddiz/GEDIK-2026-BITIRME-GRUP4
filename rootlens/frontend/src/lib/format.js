const dateTime = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" });
const dateTimeSec = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "medium" });
const clock = new Intl.DateTimeFormat("tr-TR", { timeStyle: "medium" });
const clockShort = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });
const pct1 = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });
const pct0 = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const int = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

const valid = (value) => value != null && !Number.isNaN(value);

/** null means "could not be computed" and is always shown as a dash, never as 0. */
export const percent = (value) => (valid(value) ? pct1.format(value) : "—");
export const percentRound = (value) => (valid(value) ? pct0.format(value) : "—");
export const number = (value) => (valid(value) ? num.format(value) : "—");
export const integer = (value) => (valid(value) ? int.format(value) : "—");
export const formatDate = (iso) => (iso ? dateTime.format(new Date(iso)) : "—");
export const formatDateSec = (iso) => (iso ? dateTimeSec.format(new Date(iso)) : "—");
export const formatTime = (iso) => (iso ? clock.format(new Date(iso)) : "—");
export const formatClock = (iso) => (iso ? clockShort.format(new Date(iso)) : "—");
export const formatDay = (iso) => (iso ? dayMonth.format(new Date(iso)) : "—");

export function duration(seconds) {
  if (!valid(seconds)) return "—";
  if (seconds < 90) return `${int.format(seconds)} sn`;
  return `${int.format(Math.round(seconds / 60))} dk`;
}

export const ratio = (a, b) => (b ? a / b : null);

/** Formats a measured signal by its name: rates as %, durations in ms, speeds per second. */
export function signalValue(signal = "", value) {
  if (!valid(value)) return "—";
  if (/oran/i.test(signal) && value >= 0 && value <= 1) return pct1.format(value);
  if (/süre/i.test(signal)) return `${num.format(value)} ms`;
  if (/hız/i.test(signal)) return `${num.format(value)}/sn`;
  return num.format(value);
}
