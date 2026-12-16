// Answers for The Quaker Alexa skill that come straight from the calendar, with no AI:
// the rotating day for any date, "is there school", the morning briefing, countdowns,
// and "what do we need tomorrow". They are fast and never time out, so the skill uses
// them first and only asks the AI when none of them fits the question.
//
// schedule: [{ date: 'YYYY-MM-DD', day: 'Day 3', subjects: [...] }] (school days only)
// events:   [{ title, date, endDate, time, location }]
// today:    { iso, weekday, formatted } for today in Eastern time

import { addDays } from './schoolWeek';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
  eighteenth: 18, nineteenth: 19, twentieth: 20, 'twenty first': 21, 'twenty second': 22, 'twenty third': 23,
  'twenty fourth': 24, 'twenty fifth': 25, 'twenty sixth': 26, 'twenty seventh': 27, 'twenty eighth': 28,
  'twenty ninth': 29, thirtieth: 30, 'thirty first': 31
};

// Things to remember, by subject. Edit these to match what the class actually needs.
export const NEEDS_BY_SUBJECT = {
  PE: 'sneakers for PE',
  Library: 'library books to return',
  'Walk About': 'clothes for being outside on Walk About'
};
const SHARE_DAY_NEED = 'something to share, since it is share day';

// Calendar events worth mentioning when someone asks what to bring or wear.
const NOTABLE_EVENT_RE =
  /dress[- ]?down|pajama|pj|spirit|costume|parade|picture|photo|field trip|early dismissal|half day|noon dismissal|no school|closed|wear|bring|celebration|assembly|performance|concert/i;
const CLOSED_RE = /no school|school closed|campus closed|\bbreak\b|recess|vacation|holiday|in-service|professional day/i;

export const weekdayOf = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const isWeekend = (iso) => [0, 6].includes(weekdayOf(iso));
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

export const speakDate = (iso) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(
    new Date(`${iso}T12:00:00Z`)
  );

const listify = (items) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}` : items.join('');

// "WINTER BREAK BEGINS (No School, offices open)" -> "Winter Break Begins"
export function spokenTitle(title) {
  let t = String(title || '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (t && t === t.toUpperCase()) {
    t = t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  return t;
}

// Finds the date a spoken question is about. Returns 'YYYY-MM-DD' or null.
export function parseTargetDate(question, todayIso) {
  const q = ` ${String(question || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')} `;
  if (/ day after tomorrow /.test(q)) return addDays(todayIso, 2);
  if (/ tomorrow | tmrw /.test(q)) return addDays(todayIso, 1);
  if (/ today | tonight | this morning /.test(q)) return todayIso;

  // "january 4th", "jan 4", "december eighteenth"
  const ordinalAlt = Object.keys(ORDINALS).sort((a, b) => b.length - a.length).join('|');
  const md = q.match(new RegExp(` ${MONTH_RE} (?:the )?(\\d{1,2})(?:st|nd|rd|th)? `)) ||
    q.match(new RegExp(` ${MONTH_RE} (?:the )?(${ordinalAlt}) `));
  if (md) {
    const month = MONTHS.findIndex((m) => m.startsWith(md[1].slice(0, 3)));
    const day = /^\d+$/.test(md[2]) ? Number(md[2]) : ORDINALS[md[2]];
    return nearestFutureDate(todayIso, month, day);
  }

  // "monday", "next friday", "this thursday"
  const wd = q.match(/ (next |this |on )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s? /);
  if (wd) {
    const target = WEEKDAYS.indexOf(wd[2]);
    let diff = (target - weekdayOf(todayIso) + 7) % 7;
    if (wd[1] === 'next ' && diff === 0) diff = 7;
    return addDays(todayIso, diff);
  }
  return null;
}

function nearestFutureDate(todayIso, month, day) {
  if (!(day >= 1 && day <= 31) || month < 0) return null;
  const year = Number(todayIso.slice(0, 4));
  const iso = (y) => `${y}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  // A date more than two months in the past means next year ("in january" asked in december).
  return daysBetween(todayIso, iso(year)) < -60 ? iso(year + 1) : iso(year);
}

// Minutes after midnight of an event's start time, or -1 for all-day events, so lists read in order.
const startMinutes = (e) => {
  const m = String(e.time || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);
  if (!m) return -1;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m[2]);
};

export const eventsOn = (events, iso) =>
  events
    .filter((e) => e.date <= iso && (e.endDate || e.date) >= iso)
    .sort((a, b) => startMinutes(a) - startMinutes(b));

function dayStatus(iso, schedule, events) {
  const entry = schedule.find((d) => d.date === iso) || null;
  const todays = eventsOn(events, iso);
  const closed = entry ? null : todays.find((e) => CLOSED_RE.test(e.title)) || null;
  return { entry, todays, closed, weekend: isWeekend(iso) };
}

// The latest date the rotating schedule covers. Past it we can't say a day has no school.
const scheduleEnd = (schedule) => (schedule.length ? schedule[schedule.length - 1].date : '');

function lead(iso, today) {
  if (iso === today.iso) return 'Today';
  if (iso === addDays(today.iso, 1)) return `Tomorrow, ${WEEKDAYS[weekdayOf(iso)].replace(/^./, (c) => c.toUpperCase())},`;
  return speakDate(iso);
}

const subjectsLine = (entry) =>
  entry.subjects && entry.subjects.length ? ` Kindergarten has ${listify(entry.subjects)}.` : '';

function noSchoolLine(iso, status, today) {
  const who = lead(iso, today);
  if (status.closed) return `There's no school ${who === 'Today' ? 'today' : `on ${speakDate(iso)}`}: ${spokenTitle(status.closed.title)}.`;
  if (status.weekend) return `${who === 'Today' ? 'Today' : speakDate(iso)} is a ${WEEKDAYS[weekdayOf(iso)].replace(/^./, (c) => c.toUpperCase())}, so there's no school.`;
  return `There's no school ${who === 'Today' ? 'today' : `on ${speakDate(iso)}`}.`;
}

// "What day is it (today / tomorrow / on Monday) in kindergarten", "is there school on Jan 4".
// With no date in the question, it means today. Kindergarten with no "today" used to fall
// through to the AI, which sometimes answered with an April assembly.
export function answerDay(question, schedule, events, today) {
  const q = String(question || '').toLowerCase();
  const aboutDay =
    /\b(what|which) day is (it|today|tomorrow)\b|\bday (number|is it)\b|\bin kindergarten\b|\bkindergarten (schedule|today|tomorrow|have|has)\b|\bsubjects\b|\bspecials\b|\brotation\b/.test(q);
  const aboutOpen =
    /\bis there school\b|\bschool (open|closed)\b|\bis school\b|\bdo (we|they|kids) have school\b|\bschool day\b|\bany school\b/.test(q);
  if (!aboutDay && !aboutOpen) return null;
  if (/\bwhat day is (the|a|an)\b/.test(q) && !/\bkindergarten\b/.test(q)) return null; // "what day is the parade"
  if (schedule.length === 0) return null;

  const iso = parseTargetDate(q, today.iso) || today.iso;
  if (iso < today.iso) return null;
  const status = dayStatus(iso, schedule, events);
  if (status.entry) {
    const yes = aboutOpen && !aboutDay ? 'Yes. ' : '';
    return `${yes}${lead(iso, today)} is ${status.entry.day}.${subjectsLine(status.entry)}`;
  }
  if (iso > scheduleEnd(schedule) && !status.closed) return null; // beyond what the feed covers
  return `${aboutOpen ? 'No. ' : ''}${noSchoolLine(iso, status, today)}`;
}

// Morning briefing: rotating day, subjects, what's on the calendar, and a heads-up for tomorrow.
export function answerBriefing(question, schedule, events, today) {
  const q = String(question || '').toLowerCase();
  const explicit = /\bbriefing\b|\brundown\b|\bthe plan\b|^for (today|tomorrow)\b/.test(q);
  const happening = /\bwhat'?s (happening|on|going on)\b|\bwhat is (happening|going on)\b|\banything (happening|going on)\b/.test(q);
  if ((!explicit && !happening) || schedule.length === 0) return null;
  // "What's happening at the spring fair" is about an event, not a day: leave it to the AI.
  const asked = parseTargetDate(q, today.iso);
  if (!explicit && !asked) return null;
  const iso = asked || today.iso;
  if (iso < today.iso) return null;
  const status = dayStatus(iso, schedule, events);
  if (!status.entry && iso > scheduleEnd(schedule) && status.todays.length === 0) return null;

  const parts = [];
  if (iso === today.iso) {
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    parts.push(`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}. It's ${speakDate(iso)}.`);
  }
  if (status.entry) {
    parts.push(`${iso === today.iso ? 'Today' : lead(iso, today)} is ${status.entry.day}.${subjectsLine(status.entry)}`);
    if (status.entry.day === 'Day 4') parts.push("It's share day.");
  } else {
    parts.push(noSchoolLine(iso, status, today));
  }
  const happenings = status.todays.filter((e) => e !== status.closed).slice(0, 4);
  if (happenings.length) {
    const said = happenings.map((e) => {
      const t = e.time && e.time !== 'All Day' && e.date === iso ? ` ${/ to /.test(e.time) ? 'from' : 'at'} ${e.time}` : '';
      return `${spokenTitle(e.title)}${t}`;
    });
    parts.push(`On the calendar: ${listify(said)}.`);
  } else if (status.entry) {
    parts.push('Nothing else is on the school calendar.');
  }
  if (iso === today.iso) {
    const next = addDays(iso, 1);
    const ns = dayStatus(next, schedule, events);
    if (ns.entry) parts.push(`Tomorrow is ${ns.entry.day}${ns.entry.day === 'Day 4' ? ', share day' : ''}.`);
    else if (ns.closed && !ns.weekend) parts.push(`Heads up: no school tomorrow, ${spokenTitle(ns.closed.title)}.`);
  }
  return parts.join(' ');
}

// Finds the calendar event a phrase is about ("winter break", "spring break", "the halloween parade").
const EVENT_SYNONYMS = [
  { ask: /christmas|winter|holiday (break|vacation|recess)/i, title: /winter (break|recess|vacation)|christmas|holiday (break|recess)/i },
  { ask: /spring (break|vacation|recess)|march break/i, title: /spring (break|recess|vacation)/i },
  { ask: /thanksgiving/i, title: /thanksgiving/i },
  { ask: /summer|last day of school|end of (the )?(school )?year/i, title: /last day of (school|classes)|commencement|closing/i },
  { ask: /first day (back|of school)|school (starts|resumes)|back to school/i, title: /classes resume|first day/i }
];
const STOPWORDS = new Set(
  'when what where is are the a an next this of for on in at to do does we have school day days time start starts begin begins until till til before left there how many much long weeks sleeps get it its'.split(' ')
);

export function findEvent(phrase, events, fromIso) {
  const p = String(phrase || '').toLowerCase();
  const upcoming = events.filter((e) => e.date > fromIso);
  const syn = EVENT_SYNONYMS.find((s) => s.ask.test(p));
  if (syn) return upcoming.find((e) => syn.title.test(e.title)) || null;
  const words = p.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));
  if (!words.length) return null;
  return upcoming.find((e) => words.every((w) => e.title.toLowerCase().includes(w))) || null;
}

// "How many school days until winter break", "how many days till spring break", "how long until Jan 4".
export function answerCountdown(question, schedule, events, today) {
  const q = String(question || '').toLowerCase();
  if (!/\bhow (many|long)\b|\bdays (until|till|til|left|before)\b|\bcountdown\b/.test(q)) return null;
  const m = q.match(/\b(?:until|till|til|before|to|left (?:until|till|before)?)\s+(.+)$/);
  const phrase = (m ? m[1] : q).replace(/[?.!]/g, '').trim();

  let targetIso = null;
  let name = '';
  const ev = findEvent(phrase, events, today.iso);
  if (ev) {
    targetIso = ev.date;
    name = spokenTitle(ev.title).replace(/\s+begins?$/i, '');
  } else {
    const iso = parseTargetDate(phrase, today.iso);
    if (iso && iso > today.iso) {
      targetIso = iso;
      name = speakDate(iso);
    }
  }
  if (!targetIso) return null;

  const calendarDays = daysBetween(today.iso, targetIso);
  const schoolDays = schedule.filter((d) => d.date >= today.iso && d.date < targetIso).length;
  const coversTarget = scheduleEnd(schedule) >= addDays(targetIso, -1);
  const when = ev ? ` on ${speakDate(targetIso)}` : '';
  const dayWord = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const schoolPart = coversTarget
    ? ` There ${schoolDays === 1 ? 'is 1 school day' : `are ${schoolDays} school days`} left before it${schedule.some((d) => d.date === today.iso) ? ', counting today' : ''}.`
    : '';
  const starts = ev && /break|vacation|recess/i.test(ev.title) ? ' starts' : ' is';
  const opening = ev ? `${name}${starts}${when}. That's ${dayWord(calendarDays)} away.` : `${name} is ${dayWord(calendarDays)} away.`;
  return `${opening}${schoolPart}`;
}

// "What do we need tomorrow", "what should she wear on Friday". With no date it means tomorrow.
export function answerNeeds(question, schedule, events, today) {
  const q = String(question || '').toLowerCase();
  if (!/\bwhat (do|does|should|will) .*\b(need|bring|wear|pack)\b|\bwhat to (bring|wear|pack)\b|\bneed for (school|tomorrow|today)\b/.test(q)) return null;
  if (schedule.length === 0) return null;
  const iso = parseTargetDate(q, today.iso) || addDays(today.iso, 1);
  if (iso < today.iso) return null;
  const status = dayStatus(iso, schedule, events);
  if (!status.entry) {
    if (iso > scheduleEnd(schedule) && !status.closed) return null;
    return noSchoolLine(iso, status, today);
  }

  const needs = (status.entry.subjects || []).map((s) => NEEDS_BY_SUBJECT[s]).filter(Boolean);
  if (status.entry.day === 'Day 4') needs.push(SHARE_DAY_NEED);
  const notable = status.todays.filter((e) => NOTABLE_EVENT_RE.test(e.title)).map((e) => spokenTitle(e.title));

  const parts = [`${lead(iso, today)} is ${status.entry.day}.`];
  parts.push(needs.length ? `Remember ${listify(needs)}.` : 'Nothing special from the schedule.');
  if (notable.length) parts.push(`Also on the calendar: ${listify(notable.slice(0, 3))}.`);
  parts.push('Check the class newsletter for anything else.');
  return parts.join(' ');
}
