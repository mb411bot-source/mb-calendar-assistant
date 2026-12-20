export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { loadSchoolCalendar, todayInEastern } from '../../../lib/schoolWeek';
import { breakStatus } from '../../../lib/schoolBreak';

// GET /api/break-status
// Returns { paused, reason, ... }. Make checks this before posting school emails to the
// WhatsApp group, and skips the post while `paused` is true (school break, until the
// Sunday before school starts again; see lib/schoolBreak.js).
// ?date=YYYY-MM-DD pretends "today" is that date, for testing.
// If the school calendar can't be read, `paused` is false so posts keep flowing.
export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const date = searchParams.get('date');
  const today = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : todayInEastern();
  try {
    const calendar = await loadSchoolCalendar();
    if (calendar.errors.length && calendar.rotation.length === 0 && calendar.schoolEvents.length === 0) {
      return Response.json({ date: today, paused: false, reason: `Calendar unavailable: ${calendar.errors.join('; ')}` });
    }
    return Response.json({ date: today, ...breakStatus(calendar, today) });
  } catch (err) {
    return Response.json({ date: today, paused: false, reason: `Error: ${err.message}` });
  }
}
