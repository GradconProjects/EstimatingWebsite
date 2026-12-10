/**
 * Sign-in for the portal — the ONE place a session is checked on the server.
 *
 * Boma, 10 Dec 2026 (after an outside review found the app open to anyone who
 * had the address): "i love the easy pin but i just want the app unaccessible
 * by outsiders". The PIN stays as the daily screen; what makes a browser
 * trusted is a DEVICE APPROVAL — a 6-digit code emailed to the account's own
 * address, entered once, which gives that browser a Supabase Auth session.
 * Every server function then requires that session (stage 1, this file); the
 * database and the file store follow in stage 2.
 *
 * Three modes, decided by the Vercel project's variables (server-side only):
 *   off    no SUPABASE_SECRET_KEY  → nothing can be approved, nothing is asked
 *                                    (a local copy, a preview, the app as it was)
 *   ready  the key is set          → devices can be approved, nothing is refused
 *                                    yet (the days in which both accounts approve
 *                                    their devices)
 *   on     PORTAL_AUTH=on          → every function refuses a call that carries
 *                                    no approved session
 *
 * A session counts only when (1) Supabase Auth says the token is live, (2) its
 * email is one of the portal's accounts and (3) the user carries the marker
 * `app_metadata.gradcon_portal` — written only by this server with the secret
 * key, so a user somebody signed up by themselves is never a portal account,
 * whatever email it claims.
 *
 * The secret key never leaves this module's callers, never reaches the browser
 * and is never logged. Underscore-prefixed: Vercel does not expose it as an
 * endpoint.
 */
export const SUPABASE_URL = "https://xbmyhvrcuyapoarmchpv.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Kr4dTFXhZsifAA28HmMAVQ_EDSR2DL0";

export const DEFAULT_PORTAL_USERS = ["grady@gradcon.com.au", "projects@gradcon.com.au"];
export const PORTAL_MARKER = "gradcon_portal";
export const AUTH_ROW_KEY = "gradcon-auth-codes";
export const CODE_MIN_GAP_MS = 30 * 1000;      // one code per address per 30 s
export const CODE_MAX_PER_HOUR = 6;            // and six an hour
export const VERIFY_CACHE_MS = 60 * 1000;      // a checked token is trusted for a minute
export const NOT_APPROVED = "This device is not approved for the portal yet. Reload the page and sign in — a code is emailed to your address the first time.";

const norm = (s) => String(s || "").trim().toLowerCase();

/** The accounts that may use the portal — PORTAL_USERS (comma-separated) when set, else the two. */
export function portalUsers(env = process.env) {
  const typed = String(env.PORTAL_USERS || "").split(/[,;\s]+/).map(norm).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  return typed.length ? [...new Set(typed)] : DEFAULT_PORTAL_USERS.slice();
}
export const isPortalUser = (email, env = process.env) => portalUsers(env).includes(norm(email));

/** The project's secret key (server only). Any of the three spellings. */
export function secretKey(env = process.env) {
  return String(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || "").trim();
}
const switchedOn = (v) => /^(on|true|1|yes|required)$/i.test(String(v || "").trim());

export function authMode(env = process.env) {
  if (switchedOn(env.PORTAL_AUTH)) return "on";
  return secretKey(env) ? "ready" : "off";
}

/** What the browser is told — never a key, never more than it needs to draw the sign-in screen. */
export function authStatus(env = process.env) {
  const mode = authMode(env); const canApprove = !!secretKey(env);
  return {
    mode, enforce: mode === "on", canApprove, users: portalUsers(env),
    missing: canApprove ? [] : ["SUPABASE_SECRET_KEY"],
    warning: mode === "on" && !canApprove ? "PORTAL_AUTH is on but SUPABASE_SECRET_KEY is not set: no new device can be approved until it is."
      : mode !== "off" && !String(env.CRON_SECRET || "").trim() ? "CRON_SECRET is not set in the Vercel project: until it is, the scheduled inbox and surcharge checks can be started from outside." : "",
  };
}

/** Headers for a call made with the secret key. A new-style key (sb_secret_…) goes on `apikey` ONLY —
 * Supabase rejects it as a Bearer token; a legacy service_role key is a JWT and goes on both. */
export function secretHeaders(key, extra = {}) {
  const h = { apikey: key, ...extra };
  if (/^eyJ/.test(key)) h.Authorization = `Bearer ${key}`;
  return h;
}

export function bearerOf(req) {
  const h = (req && req.headers) || {};
  const m = /^Bearer\s+(\S+)$/i.exec(String(h.authorization || h.Authorization || ""));
  return m ? m[1] : "";
}

const verified = new Map(); // token → {email, until}
export function resetVerifyCache() { verified.clear(); }

/** Is this access token a live, approved portal session? → {ok, email} | {ok:false, status, error}. */
export async function verifySession(token, env = process.env, fetchImpl = fetch, now = Date.now()) {
  if (!token) return { ok: false, status: 401, error: NOT_APPROVED };
  const hit = verified.get(token);
  if (hit && hit.until > now) return { ok: true, email: hit.email, cached: true };
  let r;
  try {
    r = await fetchImpl(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  } catch (e) {
    return { ok: false, status: 503, error: "The sign-in could not be checked just now (the sign-in service did not answer). Try again in a moment." };
  }
  if (!r.ok) {
    verified.delete(token);
    if (r.status >= 500) return { ok: false, status: 503, error: `The sign-in could not be checked just now (${r.status}). Try again in a moment.` };
    return { ok: false, status: 401, error: NOT_APPROVED };
  }
  const u = await r.json().catch(() => null);
  const email = norm(u && u.email);
  if (!email || !isPortalUser(email, env)) return { ok: false, status: 403, error: "That account is not one of the portal's accounts." };
  if (!(u.app_metadata && u.app_metadata[PORTAL_MARKER] === true)) return { ok: false, status: 403, error: "That sign-in was not issued by the portal. Sign in from the portal's own page." };
  if (verified.size > 200) verified.clear();
  verified.set(token, { email, until: now + VERIFY_CACHE_MS });
  return { ok: true, email };
}

/**
 * The check every function runs before it does anything. Returns the caller
 * ({email, enforced}) or null AFTER answering 401 / 403 / 503 itself.
 *   mode off / ready → everyone passes, as before (email is filled in when a
 *                      valid session happens to be there — never required).
 *   mode on          → only an approved session passes.
 */
export async function requireUser(req, res, env = process.env, fetchImpl = fetch) {
  if (authMode(env) !== "on") return { email: "", enforced: false };
  const v = await verifySession(bearerOf(req), env, fetchImpl);
  if (v.ok) return { email: v.email, enforced: true };
  res.status(v.status).json({ error: v.error, needsSignIn: v.status === 401 });
  return null;
}

/** Called from the portal's own page? true / false / null (no origin header: not a browser page). */
export function fromOwnOrigin(req) {
  const host = String((req.headers && req.headers.host) || "").toLowerCase();
  const from = String((req.headers && (req.headers.origin || req.headers.referer)) || "");
  if (!from) return null;
  try { return new URL(from).host.toLowerCase() === host; } catch { return false; }
}

/* ---------- issuing a code (needs the secret key) ---------- */

export const maskEmail = (email) => {
  const [name, host] = norm(email).split("@");
  if (!name || !host) return "";
  return `${name.slice(0, 2)}${"•".repeat(Math.max(2, name.length - 2))}@${host}`;
};

/** May another code go to this address now? Pure: `sent` is the list of earlier send times (ISO). */
export function codeThrottle(sent, now = Date.now()) {
  const times = (Array.isArray(sent) ? sent : []).map((t) => Date.parse(t)).filter((t) => isFinite(t) && t <= now).sort((a, b) => a - b);
  const last = times[times.length - 1];
  if (last && now - last < CODE_MIN_GAP_MS) return { ok: false, waitSec: Math.ceil((CODE_MIN_GAP_MS - (now - last)) / 1000), reason: "A code was sent a moment ago — check the inbox, or wait a few seconds for another." };
  const hour = times.filter((t) => now - t < 3600 * 1000);
  if (hour.length >= CODE_MAX_PER_HOUR) return { ok: false, waitSec: Math.ceil((3600 * 1000 - (now - hour[0])) / 1000), reason: `${CODE_MAX_PER_HOUR} codes were sent to this address in the last hour. Use the newest one, or try again later.` };
  return { ok: true, kept: hour.map((t) => new Date(t).toISOString()) };
}

async function readCodesRow(key, fetchImpl) {
  try {
    const r = await fetchImpl(`${SUPABASE_URL}/rest/v1/estimator_kv?key=eq.${encodeURIComponent(AUTH_ROW_KEY)}&select=value`, { headers: secretHeaders(key), signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const rows = await r.json();
    return (rows && rows[0] && rows[0].value) || {};
  } catch { return null; }
}
async function writeCodesRow(key, value, fetchImpl) {
  try {
    await fetchImpl(`${SUPABASE_URL}/rest/v1/estimator_kv`, { method: "POST", headers: secretHeaders(key, { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify({ key: AUTH_ROW_KEY, value, updated_at: new Date().toISOString() }), signal: AbortSignal.timeout(8000) });
  } catch { /* the throttle is a courtesy; a code that was sent stays sent */ }
}

const adminError = async (r, what) => {
  const j = await r.json().catch(() => ({}));
  const said = j.msg || j.message || j.error_description || j.error || "";
  const e = new Error(`${what} (${r.status}${said ? ": " + String(said).slice(0, 160) : ""})`);
  e.status = r.status === 401 || r.status === 403 ? 503 : 502;
  if (r.status === 401 || r.status === 403) e.message += " — check that SUPABASE_SECRET_KEY in Vercel is this project's secret key.";
  return e;
};

/** One fresh code for this address, WITHOUT Supabase sending any mail → {otp, userId, marked}.
 * An address with no account yet is given one first (the service may or may not do that itself). */
async function generateCode(email, key, fetchImpl, randomHex) {
  const ask = () => fetchImpl(`${SUPABASE_URL}/auth/v1/admin/generate_link`, { method: "POST", headers: secretHeaders(key, { "Content-Type": "application/json" }), body: JSON.stringify({ type: "magiclink", email }), signal: AbortSignal.timeout(10000) });
  let r = await ask();
  if (!r.ok && (r.status === 404 || r.status === 422 || r.status === 400)) {
    const made = await fetchImpl(`${SUPABASE_URL}/auth/v1/admin/users`, { method: "POST", headers: secretHeaders(key, { "Content-Type": "application/json" }), body: JSON.stringify({ email, email_confirm: true, password: randomHex, app_metadata: { [PORTAL_MARKER]: true } }), signal: AbortSignal.timeout(10000) });
    if (made.ok) r = await ask();
  }
  if (!r.ok) throw await adminError(r, "The sign-in code could not be created");
  const j = await r.json().catch(() => ({}));
  const props = j.properties || j;
  const user = j.user || j;
  const otp = String(props.email_otp || "");
  if (!/^\d{6,10}$/.test(otp)) { const e = new Error("The sign-in service returned no code."); e.status = 502; throw e; }
  return { otp, userId: String(user.id || ""), marked: !!(user.app_metadata && user.app_metadata[PORTAL_MARKER] === true) };
}

/** Make this user a portal account: the marker, a confirmed address, and a random password nobody
 * knows (so a password somebody set on the address before it was ours can never sign in). */
async function markPortalUser(userId, key, fetchImpl, randomHex) {
  const r = await fetchImpl(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: "PUT", headers: secretHeaders(key, { "Content-Type": "application/json" }), body: JSON.stringify({ app_metadata: { [PORTAL_MARKER]: true }, email_confirm: true, password: randomHex }), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw await adminError(r, "The account could not be prepared");
}

export function codeEmail(otp, { device = "" } = {}) {
  return {
    subject: `${otp} is your Gradcon portal code`,
    text: [
      `Your Gradcon portal code is ${otp}`,
      "",
      "Enter it on the sign-in page to approve that computer or phone. It is asked once per device; after that the PIN is all you need.",
      device ? `Requested from: ${device}` : "",
      "",
      "The code stops working after about an hour, and as soon as a newer one is sent.",
      "If you did not ask for this, ignore it — nobody can get in without the code — and tell the office.",
    ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n"),
  };
}

/**
 * POST {action:"start", email} → a code is created and emailed to that address.
 * deps: {sendMail({to, subject, text}) → resolves or throws {status, message}, randomHex(), now()}.
 */
export async function startApproval(body, env = process.env, fetchImpl = fetch, deps = {}) {
  const email = norm(body && body.email);
  const now = deps.now ? deps.now() : Date.now();
  if (!isPortalUser(email, env)) return { status: 403, body: { error: "That address is not one of the portal's accounts." } };
  const key = secretKey(env);
  if (!key) return { status: 503, body: { error: "Device approval is not set up on the server yet — SUPABASE_SECRET_KEY is missing from the Vercel project's Environment Variables.", missing: ["SUPABASE_SECRET_KEY"] } };
  if (!deps.sendMail) return { status: 500, body: { error: "No way to send the code was given." } };

  const row = await readCodesRow(key, fetchImpl);
  const sent = (row && row.sent && row.sent[email]) || [];
  const gate = codeThrottle(sent, now);
  if (!gate.ok) return { status: 429, body: { error: gate.reason, waitSec: gate.waitSec } };

  try {
    const rnd = deps.randomHex ? deps.randomHex() : (await import("node:crypto")).randomBytes(32).toString("hex");
    let code = await generateCode(email, key, fetchImpl, rnd);
    if (!code.marked) {
      if (!code.userId) return { status: 502, body: { error: "The sign-in service did not say which account the code is for." } };
      await markPortalUser(code.userId, key, fetchImpl, rnd);
      code = await generateCode(email, key, fetchImpl, rnd); // a code made after the account was made ours
    }
    const mail = codeEmail(code.otp, { device: String((body && body.device) || "").replace(/[^\w .,()/-]/g, "").slice(0, 80) });
    await deps.sendMail({ to: email, subject: mail.subject, text: mail.text });
  } catch (e) {
    return { status: e.status || 502, body: { error: e.message || "The code could not be sent.", needsReconnect: !!e.needsReconnect } };
  }
  if (row) await writeCodesRow(key, { ...row, sent: { ...(row.sent || {}), [email]: [...gate.kept, new Date(now).toISOString()] } }, fetchImpl);
  return { status: 200, body: { ok: true, sentTo: maskEmail(email), waitSec: Math.ceil(CODE_MIN_GAP_MS / 1000) } };
}
