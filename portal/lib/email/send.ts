import { Resend } from "resend";
import type { Db } from "../db";
import { env } from "../env";

export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  attachments?: { filename: string; content: Buffer }[];
  /** Bookkeeping for the messages table. */
  contractorId: string | null;
  invoiceId?: string | null;
  kind: "invoice" | "reminder" | "receipt" | "owner_notice" | "sign_in";
};

type Transport = (e: OutgoingEmail) => Promise<{ id: string | null; status: string }>;

let override: Transport | undefined;

/** Replace the transport (tests). */
export function setEmailTransport(t: Transport | undefined) {
  override = t;
}

const logTransport: Transport = async (e) => {
  console.log(`[email:log] to=${e.to} subject="${e.subject}"\n${e.text}\n`);
  return { id: null, status: "logged" };
};

const resendTransport: Transport = async (e) => {
  const resend = new Resend(env.resendApiKey);
  const { data, error } = await resend.emails.send({
    from: env.emailFrom,
    to: e.to,
    subject: e.subject,
    html: e.html,
    text: e.text,
    replyTo: e.replyTo ?? undefined,
    attachments: e.attachments?.map((a) => ({ filename: a.filename, content: a.content })),
  });
  if (error) throw new Error(`Resend error: ${error.message}`);
  return { id: data?.id ?? null, status: "sent" };
};

/**
 * Send an email and record it in the messages table. With EMAIL_MODE=log (the default)
 * nothing leaves the server: the email is printed and stored for the dev outbox.
 */
export async function sendEmail(db: Db, email: OutgoingEmail): Promise<void> {
  const transport = override ?? (env.emailMode === "resend" ? resendTransport : logTransport);
  const result = await transport(email);
  await db.query(
    `insert into messages (contractor_id, invoice_id, channel, recipient, kind, subject, body_html, provider_message_id, status)
     values ($1, $2, 'email', $3, $4, $5, $6, $7, $8)`,
    [email.contractorId, email.invoiceId ?? null, email.to, email.kind, email.subject, email.html, result.id, result.status],
  );
}
