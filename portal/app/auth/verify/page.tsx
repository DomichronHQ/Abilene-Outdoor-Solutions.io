import Link from "next/link";
import { completeSignIn } from "./actions";

// The link opens this page and a button finishes sign-in, so email scanners that
// prefetch links can't use up the one-time token.
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ token?: string; expired?: string }> }) {
  const { token, expired } = await searchParams;
  if (expired || !token) {
    return (
      <main style={{ maxWidth: 420 }}>
        <h1>Link expired</h1>
        <p>That sign-in link was already used or has expired.</p>
        <Link className="btn" href="/login">Get a new link</Link>
      </main>
    );
  }
  return (
    <main style={{ maxWidth: 420 }}>
      <h1>Sign in</h1>
      <form action={completeSignIn} className="card">
        <input type="hidden" name="token" value={token} />
        <button className="btn big">Continue to your invoices</button>
      </form>
    </main>
  );
}
