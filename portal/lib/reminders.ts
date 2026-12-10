import { system } from "./db";
import { addDays, todayIn } from "./invoices";
import { sendReminderEmail } from "./notify";

/**
 * Automatic email reminders: one on the due date and one 3 days after it, never after
 * the invoice is paid or voided. Run once a day by the host's scheduler.
 */
export async function sendDueReminders(now = new Date()): Promise<{ sent: number; failed: number }> {
  const candidates = await system(async (db) => {
    const { rows } = await db.query(
      `select i.id, i.contractor_id, i.due_date, c.time_zone,
         (select count(*) from messages m where m.invoice_id = i.id and m.kind = 'reminder' and m.status <> 'failed') as reminders
       from invoices i
       join contractors c on c.id = i.contractor_id
       join customers cu on cu.id = i.customer_id
       where i.status in ('sent', 'viewed', 'payment_failed')
         and c.status = 'active' and cu.email is not null
         and i.due_date <= (now() at time zone 'UTC')::date + 1`,
    );
    return rows as { id: string; contractor_id: string; due_date: string; time_zone: string; reminders: number }[];
  });
  let sent = 0;
  let failed = 0;
  for (const r of candidates) {
    const today = todayIn(r.time_zone, now);
    const due = (r.reminders === 0 && today >= r.due_date) || (r.reminders === 1 && today >= addDays(r.due_date, 3));
    if (!due) continue;
    try {
      await system((db) => sendReminderEmail(db, r.contractor_id, r.id));
      sent++;
    } catch (err) {
      failed++;
      console.error(`Reminder for invoice ${r.id} failed`, err);
    }
  }
  return { sent, failed };
}
