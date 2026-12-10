import { env } from "@/lib/env";
import { sendDueReminders } from "@/lib/reminders";
import { safeEqual } from "@/lib/tokens";

/** Run daily by the host's scheduler (e.g. Vercel Cron) with Authorization: Bearer <CRON_SECRET>. */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${env.cronSecret}`)) return new Response("Unauthorized", { status: 401 });
  return Response.json(await sendDueReminders());
}
