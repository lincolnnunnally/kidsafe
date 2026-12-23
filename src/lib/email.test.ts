import { test } from "node:test";
import assert from "node:assert/strict";
import { emailConfigured, sendEmail } from "./email.ts";

const mail = { to: "a@x.org", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

/** Send once with the shared service answering `shared`; say who was called and whether it threw. */
async function run(shared: () => Response, extra: { mustArrive?: boolean; from?: string } = {}) {
  const calls: { who: string; body: Record<string, unknown> }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const who = String(url).includes("shared-email") ? "shared" : "own";
    calls.push({ who, body: JSON.parse(String(init.body)) });
    return who === "shared" ? shared() : new Response("{}");
  }) as typeof fetch;
  const ok = await sendEmail({ ...mail, ...extra }).then(() => true, () => false);
  globalThis.fetch = real;
  return { who: calls.map((c) => c.who).join(","), ok, calls };
}
const answer = (status: number, body: unknown = {}) => () => new Response(JSON.stringify(body), { status });
const dead = () => { throw new Error("timed out"); };

test("without the shared key everything goes our own way, as before", async () => {
  delete process.env.SHARED_EMAIL_KEY;
  process.env.RESEND_API_KEY = "re_test";
  assert.equal((await run(answer(200))).who, "own");
});

test("the shared service first, with our reply address, and our own sender only when nothing went out", async () => {
  process.env.SHARED_EMAIL_KEY = "k";
  process.env.RESEND_REPLY_TO = "help@x.org";
  const sent = await run(answer(200, { send: { status: "sent" } }));
  assert.equal(sent.who, "shared");
  assert.equal(sent.calls[0].body.kind, "service");
  assert.equal(sent.calls[0].body.reply_to, "help@x.org");
  for (const a of [answer(400), answer(401), answer(429), answer(503), answer(200, { send: { status: "failed" } })]) {
    const r = await run(a);
    assert.deepEqual([r.who, r.ok], ["shared,own", true]);
  }
  for (const a of [answer(500), answer(200, { send: { status: "unknown" } }), dead]) {
    const r = await run(a);
    assert.deepEqual([r.who, r.ok], ["shared", false]);
  }
});

test("a found-child alert goes our own way whenever the service doesn't confirm", async () => {
  for (const a of [answer(500), answer(503), answer(200, { send: { status: "unknown" } }), dead]) {
    const r = await run(a, { mustArrive: true });
    assert.deepEqual([r.who, r.ok], ["shared,own", true]);
  }
  assert.equal((await run(answer(200, { send: { status: "sent" } }), { mustArrive: true })).who, "shared");
});

test("another sender name keeps our own sender, and the shared key alone is enough to send", async () => {
  assert.equal((await run(answer(200), { from: "Other <o@emails.unitedundergod.org>" })).who, "own");
  delete process.env.RESEND_API_KEY;
  assert.equal(emailConfigured(), true);
});
