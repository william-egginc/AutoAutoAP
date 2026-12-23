/** Weekly events, Pacific time, 9:00 AM to 9:00 AM: research sale Friday to Saturday, 2x earnings Monday to Tuesday. */
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const parts = ms => {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { day: DAYS.indexOf(p.weekday), sec: +p.hour * 3600 + +p.minute * 60 + +p.second };
};
const START = { sale: 5, boost: 1 };
export function scheduled(kind, ms) {
  const { day, sec } = parts(ms), d = START[kind];
  return (day === d && sec >= 32400) || (day === (d + 1) % 7 && sec < 32400);
}
/** The next 9:00 AM Pacific strictly after `ms` (daylight saving handled by asking again). */
export function nextNine(ms) {
  const { sec } = parts(ms);
  let t = ms - (ms % 1000) + ((sec < 32400 ? 32400 - sec : 86400 - sec + 32400)) * 1000;
  const off = parts(t).sec - 32400;
  if (Math.abs(off) <= 7200) t -= off * 1000;
  return t > ms ? t : t + 86400e3;
}
/** The next time `kind` turns on or off. */
export function nextFlip(kind, ms) {
  const now = scheduled(kind, ms);
  let t = ms;
  for (let i = 0; i < 9; i++) { t = nextNine(t); if (scheduled(kind, t) !== now) return t; }
  return Infinity;
}
