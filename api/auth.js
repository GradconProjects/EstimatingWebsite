/**
 * Sign-in for the portal: device approval by an emailed code.
 *   GET                              → {auth: {mode, enforce, canApprove, users, …}} — what the sign-in
 *                                      screen needs to draw itself; no key, nothing private.
 *   POST {action:"start", email}     → a 6-digit code is created for that portal account and emailed
 *                                      to it from the projects@ connection. The browser then verifies
 *                                      the code with Supabase Auth directly and holds the session.
 *   POST {action:"whoami"}           → {ok, email} for the session the call carries (Settings).
 *
 * The rules are in api/_auth.js. The code email is the ONE message this app sends that nobody
 * approved on a screen first: it goes only to the portal's own two addresses, only when one of
 * them asks to approve a device, and says nothing but the code.
 */
import * as Au from "./_auth.js";
import * as Gm from "./_google.js";

export const config = { maxDuration: 30 };

/** Emails the code from the connected mailbox. Throws with the reason in plain words. */
export async function sendCodeMail({ to, subject, text }, env = process.env, fetchImpl = fetch) {
  const fail = (message, status, extra = {}) => Object.assign(new Error(message), { status }, extra);
  if (!Gm.googleConfigured(env)) throw fail("The code could not be emailed: Google mail is not configured on the server.", 503);
  const conn = await Gm.readConnection(fetchImpl);
  if (!Gm.hasSendScope(conn)) throw fail("The code could not be emailed: the projects@ mailbox is not connected for sending. On a device that is already approved, open Settings → Google mail & Drive and reconnect it.", 409, { needsReconnect: true });
  let tok;
  try { tok = await Gm.accessToken(env, fetchImpl); } catch (e) { throw fail(`The code could not be emailed: ${e.message}`, e.status || 502); }
  try {
    return await Gm.sendMessage({ to, toName: "", fromName: "Gradcon portal", subject, text, replyTo: tok.email, attachments: [], cc: [] }, tok.token, tok.email, fetchImpl);
  } catch (e) { throw fail(`The code could not be emailed: ${e.message}`, e.status || 502); }
}

export async function runAuth(body, req, env = process.env, fetchImpl = fetch, deps = {}) {
  const action = body && body.action;
  if (action === "start") {
    return Au.startApproval(body, env, fetchImpl, { sendMail: (m) => sendCodeMail(m, env, fetchImpl), ...deps });
  }
  if (action === "whoami") {
    const v = await Au.verifySession(Au.bearerOf(req), env, fetchImpl);
    return v.ok ? { status: 200, body: { ok: true, email: v.email, mode: Au.authMode(env) } } : { status: v.status, body: { ok: false, error: v.error, needsSignIn: v.status === 401 } };
  }
  return { status: 400, body: { error: 'action must be "start" or "whoami"' } };
}

export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  if (req.method === "GET") { res.status(200).json({ auth: Au.authStatus() }); return; }
  if (req.method !== "POST") { res.status(405).json({ error: "GET or POST only" }); return; }
  if (Au.fromOwnOrigin(req) !== true) { res.status(403).json({ error: "The portal only." }); return; }
  const out = await runAuth(req.body || {}, req);
  res.status(out.status).json(out.body);
}
