"use server";

import { redirect } from "next/navigation";
import { createCheckoutForToken, PayError, type PayMethod } from "@/lib/checkout";

export async function payAction(form: FormData) {
  const token = String(form.get("token") ?? "");
  const method: PayMethod = form.get("method") === "card" ? "card" : "bank";
  let url: string;
  try {
    url = await createCheckoutForToken(token, method);
  } catch (err) {
    if (!(err instanceof PayError)) console.error(err);
    redirect(`/i/${token}?checkout=error`);
  }
  redirect(url);
}
