/* Date arithmetic for check-ins and alarms. No page, no state, no imports, so
 * tools/check.mjs can test it.
 *
 * Days are local calendar days, stepped with the Date constructor rather than
 * by 24 hours, so a daylight-saving change never breaks a streak. */

export const STREAK_GOAL = 7;

const two = (n) => String(n).padStart(2, "0");

export const localDay = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

const daysBack = (now, n) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));

/* Days in a row up to today. Not having checked in yet today doesn't end a
 * streak; missing all of yesterday does. */
export function streakOf(checkins, now = new Date()) {
  const days = new Set(checkins);
  let back = days.has(localDay(now)) ? 0 : 1;
  let streak = 0;
  while (days.has(daysBack(now, back))) {
    streak += 1;
    back += 1;
  }
  return streak;
}

/* When an alarm next goes off, in epoch ms, strictly after now. days holds
 * weekdays (0 is Sunday); empty means once, at the next such time. */
export function nextRing({ time, days }, now = new Date()) {
  const [h, m] = time.split(":").map(Number);
  for (let ahead = 0; ahead <= 8; ahead += 1) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, h, m);
    if (at > now && (!days.length || days.includes(at.getDay()))) return at.getTime();
  }
  return 0;
}

/* 65000 -> "1:05". Rounds up, so a timer shows 0:00 only when it is done. */
export function countdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
