import { notFound } from "next/navigation";
import { system } from "@/lib/db";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Development only: emails captured with EMAIL_MODE=log, including sign-in links. */
export default async function OutboxPage() {
  if (env.isProduction) notFound();
  const { rows } = await system((db) =>
    db.query(`select id, recipient, kind, subject, body_html, status, sent_at from messages where channel = 'email' order by sent_at desc limit 30`),
  );
  return (
    <main>
      <h1>Dev outbox</h1>
      <p className="muted">Emails captured locally (EMAIL_MODE={env.emailMode}). Nothing here was delivered.</p>
      {rows.map((m) => (
        <details key={m.id} className="card">
          <summary>
            <strong>{m.subject}</strong> → {m.recipient} <span className="badge">{m.kind}</span> <span className="small muted">{new Date(m.sent_at).toLocaleString("en-US")} · {m.status}</span>
          </summary>
          <iframe title={m.subject} srcDoc={m.body_html} style={{ width: "100%", height: 520, border: "1px solid #dcdad0", marginTop: 8 }} sandbox="allow-popups allow-top-navigation-by-user-activation" />
        </details>
      ))}
    </main>
  );
}
