const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SALES_HEAD = 'sales-head@leaddesk.example';

function istDate(date) {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// The daily summary covers the 24 hours ending at the latest 9:00 AM IST.
export function digestWindow(now = new Date()) {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const end = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 9) - IST_OFFSET_MS,
  );
  if (istNow.getUTCHours() < 9) end.setTime(end.getTime() - DAY_MS);

  const start = new Date(end.getTime() - DAY_MS);
  return { ymd: istDate(end), startYmd: istDate(start), start, end };
}

export async function runDigest(db, mailer, now = new Date()) {
  const { ymd, startYmd, start, end } = digestWindow(now);
  const leads = db
    .prepare('SELECT id, name, email, team, created_at FROM leads WHERE created_at >= ? AND created_at < ? ORDER BY created_at')
    .all(start.toISOString(), end.toISOString());

  const lines = leads.map((l) => `- ${l.name} (${l.email}), ${l.team}`);
  const window = `${startYmd} 9:00 AM IST to ${ymd} 9:00 AM IST`;
  const body = leads.length
    ? `${leads.length} new leads from ${window}:\n${lines.join('\n')}`
    : `No new leads from ${window}.`;
  await mailer.send({ to: SALES_HEAD, subject: `Lead summary for ${ymd}`, body });

  return { date: ymd, count: leads.length, leads };
}
