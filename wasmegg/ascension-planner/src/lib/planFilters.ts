/**
 * The hours a board row was planned for, in words: My Runs' hours column (`hoursLabel`, `hoursTitle`) and the
 * readers of a row's `window` (`parseWindow`: lib/currentAnswer.ts, lib/myRunsDashboard.ts).
 *
 * This was the My plans filter bar's module (Compare's My plans tab became My Runs on 15 Oct 2026, with its own
 * filters); the bar went with code review 22 Nov 2026, dead-lib-7. The hours are read from the row as sent: `window`
 * (the text search/availabilitySchedule.ts `describeAvailability` writes, or lib/weekWindow.ts's weekly text).
 */
import { CUSTOM_WEEK_HOURS, scheduleText } from './leaderboardRank';
import { parseWeekWindow, weekAwakeCount } from './weekWindow';
import { formatClockTime } from './timeStyleWords';
import { showSchedule } from './displayTime';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** An hour of the day on a 12-hour clock: `7:00 AM`, `12:00 PM`, `12:00 AM` (lib/timeStyleWords.ts). */
export function hour12(hour: number): string {
  return formatClockTime(hour);
}

/**
 * A row's `window` read back into hours and days: `every day 07:00-23:00 America/Chicago`,
 * `Mon,Sat 09:00-01:00 UTC`, `every day all day UTC`. Null for no schedule or text it cannot read.
 */
export function parseWindow(
  window: string | null | undefined
): { days: number[]; fromHour: number; toHour: number; timezone: string } | null {
  if (!window) return null;
  const m = /^(every day|[A-Za-z]{3}(?:,[A-Za-z]{3})*) (all day|(\d{1,2}):00-(\d{1,2}):00)(?: (\S+))?\s*$/.exec(
    window.trim()
  );
  if (!m) return null;
  const days = m[1] === 'every day' ? [] : m[1].split(',').map(d => DAYS.indexOf(d));
  if (days.some(d => d < 0)) return null;
  const allDay = m[2] === 'all day';
  return {
    days,
    fromHour: allDay ? 0 : Number(m[3]),
    toHour: allDay ? 0 : Number(m[4]),
    timezone: m[5] ?? '',
  };
}

/** `7 am–11 pm`, `Sat, Sun 9 am–1 am`, `all day`, or `Any hour` for no schedule. */
export function hoursLabel(window: string | null | undefined): string {
  if (!window) return 'Any hour';
  if (parseWeekWindow(window)) return CUSTOM_WEEK_HOURS; // R10: a week that is not one daily window
  const a = parseWindow(window);
  if (!a) return scheduleText(window);
  const days = [...new Set(a.days)].sort((x, y) => x - y);
  const dayText = !days.length || days.length === 7 ? '' : `${days.map(d => DAYS[d]).join(', ')} `;
  const hours = a.fromHour === a.toHour ? 'all day' : `${hour12(a.fromHour)}–${hour12(a.toHour)}`;
  return `${dayText}${hours}`;
}

/** The full schedule for a tooltip, by the player's clock (lib/displayTime.ts `showSchedule`). */
export function hoursTitle(window: string | null | undefined): string {
  if (!window) return 'Planned for play at any hour (no awake hours set)';
  const wk = parseWeekWindow(window);
  if (wk) {
    const n = weekAwakeCount(window)!;
    return `Awake hours that differ by day: ${n} ${n === 1 ? 'hour' : 'hours'} a week you can play, in ${wk.timezone || 'its own timezone'}.`;
  }
  const a = parseWindow(window);
  return a ? showSchedule({ ...a, timezone: a.timezone || 'its own timezone' }) : window;
}
