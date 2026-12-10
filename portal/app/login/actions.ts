"use server";

import { render } from "@react-email/render";
import { createLoginToken } from "@/lib/auth";
import { getContractor } from "@/lib/contractors";
import { system } from "@/lib/db";
import { sendEmail } from "@/lib/email/send";
import { SignInEmail } from "@/lib/email/templates";
import { env } from "@/lib/env";

export async function requestSignInLink(_prev: unknown, form: FormData): Promise<{ sent: boolean; error?: string }> {
  const email = String(form.get("email") ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { sent: false, error: "Enter a valid email address." };
  const created = await createLoginToken(email);
  if (created) {
    await system(async (db) => {
      const contractor = await getContractor(db, created.contractorId);
      const el = SignInEmail({ brand: contractor, link: `${env.appUrl}/auth/verify?token=${created.token}` });
      await sendEmail(db, {
        to: email.toLowerCase(),
        subject: "Your sign-in link",
        html: await render(el),
        text: await render(el, { plainText: true }),
        contractorId: created.contractorId,
        kind: "sign_in",
      });
    });
  }
  // Same answer whether or not the email has an account, so the form can't be used to find owners.
  return { sent: true };
}
