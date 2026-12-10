"use server";

import { redirect } from "next/navigation";
import { clearSessionCookie, consumeLoginToken, setSessionCookie } from "@/lib/auth";

export async function completeSignIn(form: FormData) {
  const session = await consumeLoginToken(String(form.get("token") ?? ""));
  if (!session) redirect("/auth/verify?expired=1");
  await setSessionCookie(session);
  redirect("/dashboard");
}

export async function signOut() {
  await clearSessionCookie();
  redirect("/login");
}
