"use client";

import { useActionState } from "react";
import { requestSignInLink } from "./actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(requestSignInLink, { sent: false });
  return (
    <main style={{ maxWidth: 420 }}>
      <h1>Sign in</h1>
      {state.sent ? (
        <p className="success">If that email belongs to an account, a sign-in link is on its way. It works once and expires in 15 minutes.</p>
      ) : (
        <form action={action} className="card">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          {state.error ? <p className="error">{state.error}</p> : null}
          <p className="muted small">We'll email you a one-time link. There's no password.</p>
          <button className="btn big" disabled={pending}>{pending ? "Sending…" : "Email me a sign-in link"}</button>
        </form>
      )}
    </main>
  );
}
