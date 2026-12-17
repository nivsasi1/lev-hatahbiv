// Store opening hours, evaluated in Israel time so the answer is right for a
// shopper abroad too. Mirrors store.hours in data/catalog.ts (Sun–Fri
// mornings; Sun, Mon, Wed, Thu afternoons) — keep the two in sync.
import { useEffect, useState } from "react";

type Slot = [number, number]; // minutes from midnight
const MORNING: Slot = [9 * 60, 13 * 60 + 30];
const AFTERNOON: Slot = [16 * 60, 19 * 60];
const WEEK: Slot[][] = [
  [MORNING, AFTERNOON], // Sun
  [MORNING, AFTERNOON], // Mon
  [MORNING], // Tue
  [MORNING, AFTERNOON], // Wed
  [MORNING, AFTERNOON], // Thu
  [MORNING], // Fri
  [], // Sat
];
const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const DAY_KEYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const hhmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

// day of week + minutes since midnight, in Israel
const israelNow = (now: Date) => {
  let day = now.getDay();
  let mins = now.getHours() * 60 + now.getMinutes();
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jerusalem",
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const d = DAY_KEYS.indexOf(get("weekday"));
    if (d >= 0) {
      day = d;
      mins = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
    }
  } catch {
    /* no Intl timezone support → local clock */
  }
  return { day, mins };
};

// "מחר ב־9:00" / "ביום ראשון ב־9:00" — the next opening after today
const nextOpening = (day: number) => {
  for (let i = 1; i <= 7; i++) {
    const d = (day + i) % 7;
    if (WEEK[d].length) return `${i === 1 ? "מחר" : `ביום ${DAY_NAMES[d]}`} ב־${hhmm(WEEK[d][0][0])}`;
  }
  return "";
};

export type OpenStatus = { open: boolean; label: string };

export const openStatus = (now = new Date()): OpenStatus => {
  const { day, mins } = israelNow(now);
  for (const [from, to] of WEEK[day]) {
    if (mins >= from && mins < to) return { open: true, label: `פתוח עכשיו · עד ${hhmm(to)}` };
  }
  const laterToday = WEEK[day].find(([from]) => from > mins);
  if (laterToday) return { open: false, label: `סגור כרגע · נפתח היום ב־${hhmm(laterToday[0])}` };
  const next = nextOpening(day);
  return { open: false, label: next ? `סגור כרגע · נפתח ${next}` : "סגור כרגע" };
};

// Today at a glance, for the phone homepage: whether the door is open, and the
// day's hours ("היום 9:00–13:30, 16:00–19:00") — or, once today is over or on
// Saturday, the next opening ("נפתח מחר ב־9:00").
export type TodayHours = { open: boolean; state: string; hours: string };

export const todayHours = (now = new Date()): TodayHours => {
  const { day, mins } = israelNow(now);
  const slots = WEEK[day];
  const open = slots.some(([from, to]) => mins >= from && mins < to);
  const later = slots.some(([from]) => from > mins);
  if (open || later)
    return {
      open,
      state: open ? "פתוח עכשיו" : "סגור כרגע",
      hours: `היום ${slots.map(([f, t]) => `${hhmm(f)}–${hhmm(t)}`).join(", ")}`,
    };
  const next = nextOpening(day);
  return {
    open: false,
    state: slots.length ? "סגור כרגע" : "סגור היום",
    hours: next ? `נפתח ${next}` : "",
  };
};

// re-evaluate once a minute so a page left open keeps the right answer
const useTicking = <T,>(read: () => T) => {
  const [v, setV] = useState<T>(read);
  useEffect(() => {
    const t = setInterval(() => setV(read()), 60_000);
    return () => clearInterval(t);
  }, []);
  return v;
};

export const useOpenStatus = () => useTicking(() => openStatus());
export const useTodayHours = () => useTicking(() => todayHours());
