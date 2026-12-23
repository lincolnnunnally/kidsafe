// Email sent through the service every app shares (AppEngine source-of-truth/shared-email.md, owner 2026-12-23).
// SHARED_EMAIL_KEY signs as "Kid Safe". Remove it and redeploy to go back to our own sender (lib/email.ts).

const URL = "https://uqhqulrqcygsmmzdzemx.supabase.co/functions/v1/shared-email/v1/send";

type Mail = { to: string; subject: string; html: string; text: string; replyTo?: string };

/**
 * "not_sent": the service answered that nothing went out, so our own sender may send it.
 * "unsure": it may have gone out.
 */
export async function sendShared({ replyTo, ...mail }: Mail, key: string, timeoutMs = 20_000): Promise<"sent" | "not_sent" | "unsure"> {
  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "service", external_ref: crypto.randomUUID(), ...mail, ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json().catch(() => ({}))) as { send?: { status?: string }; error?: string };
    const status = body.send?.status;
    if (res.ok && status === "sent") return "sent";
    console.error("[mail] shared service did not send:", res.status, status ?? "", String(body.error ?? "").slice(0, 120));
    return [400, 401, 429, 503].includes(res.status) || (res.ok && status === "failed") ? "not_sent" : "unsure";
  } catch {
    console.error("[mail] no answer from the shared service");
    return "unsure";
  }
}
