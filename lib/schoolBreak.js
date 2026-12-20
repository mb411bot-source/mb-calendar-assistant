// School-break pause for the MB411 WhatsApp group.
//
// Rory's rule (2026-12-20): during a school break, send no WhatsApp updates or messages
// until the Sunday before school starts again.
//
// How a break is found:
// - A school day is a weekday that has a Day 1-7 entry on the rotating schedule and no
//   closure event. Past the end of the rotating schedule, any weekday without a closure
//   event counts as a school day (so a missing feed never pauses the group by mistake).
// - A break is a stretch between two school days with at least 3 weekdays off. That
//   covers Thanksgiving, winter and spring break, but not a long weekend (a Friday and a
//   Monday off) or a single holiday.
// - The pause starts the day after the last school day before the break (so the weekend
//   before the break is quiet too) and ends at the start of the Sunday before the first
//   school day after it. That Sunday's 9 AM weekly update goes out as normal.

// Adds whole days to a YYYY-MM-DD string (same as schoolWeek.js; kept local so this file
// has no dependencies and can be tested on its own).
const addDays = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days, 12)).toISOString().slice(0, 10);
};

const CLOSURE =
  /no school|school (is |and offices )?closed|\b(winter|spring|thanksgiving|fall|mid-winter|holiday) (break|recess|weekend|vacation)\b|\bbreak\b|\brecess\b/i;
// School-day events that mention a break are not closures.
const NOT_CLOSURE = /last day of classes|before break|classes resume|first day/i;

// A break can't be longer than this; past it we stop looking and don't pause.
const MAX_LOOK_DAYS = 45;
const MIN_WEEKDAYS_OFF = 3;

const weekday = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = Sunday
const isWeekend = (iso) => weekday(iso) === 0 || weekday(iso) === 6;

const longDate = (iso) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(
    new Date(`${iso}T12:00:00Z`)
  );

// "WINTER BREAK BEGINS (No School, offices open)" -> "Winter Break"
const tidyTitle = (t) =>
  t
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(begins?|starts?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([A-Z])([A-Z’']{2,})\b/g, (m, first, rest) => first + rest.toLowerCase()) || 'School break';

export function breakStatus({ schoolEvents, rotation }, todayIso) {
  const rotationDates = new Set(rotation.map((r) => r.date));
  const rotationEnd = rotation.reduce((max, r) => (r.date > max ? r.date : max), '');
  const closures = schoolEvents.filter((e) => CLOSURE.test(e.title) && !NOT_CLOSURE.test(e.title));
  const closureOn = (iso) => closures.find((e) => e.date <= iso && iso <= e.lastDate);

  const isSchoolDay = (iso) => {
    if (isWeekend(iso) || closureOn(iso)) return false;
    return iso > rotationEnd ? true : rotationDates.has(iso);
  };

  if (isSchoolDay(todayIso)) return { paused: false, reason: `${todayIso} is a school day` };

  let last = '';
  for (let i = 1; i <= MAX_LOOK_DAYS && !last; i++) {
    const d = addDays(todayIso, -i);
    if (isSchoolDay(d)) last = d;
  }
  let next = '';
  for (let i = 1; i <= MAX_LOOK_DAYS && !next; i++) {
    const d = addDays(todayIso, i);
    if (isSchoolDay(d)) next = d;
  }
  if (!last || !next) return { paused: false, reason: 'No school day found nearby, so not treating this as a break' };

  const daysOff = [];
  for (let d = addDays(last, 1); d < next; d = addDays(d, 1)) if (!isWeekend(d)) daysOff.push(d);
  if (daysOff.length < MIN_WEEKDAYS_OFF) {
    return { paused: false, reason: `Only ${daysOff.length} weekday(s) off between ${last} and ${next}, not a break` };
  }

  // The Sunday on or before the day school starts again.
  const resumeSunday = addDays(next, -weekday(next));
  const title = daysOff.map(closureOn).find(Boolean)?.title || 'School break';
  const info = { breakTitle: tidyTitle(title), lastSchoolDay: last, schoolResumes: next, postsResume: resumeSunday };
  if (todayIso >= resumeSunday) {
    return { paused: false, reason: `Break ends; posts resumed on ${longDate(resumeSunday)}`, ...info };
  }
  return {
    paused: true,
    reason: `School break (${info.breakTitle}): no WhatsApp posts until ${longDate(resumeSunday)}. School resumes ${longDate(next)}.`,
    ...info
  };
}
