/* The Holcim production & transport surcharge, followed from the mailbox (Boma, 10 Dec 2026: "automatically get
 * transport and production surcharge from the email and update accordingly and inform").
 *
 * GET  (Vercel cron)            → check the mailbox, apply a clear notice to the Rates Library
 * GET  (the portal)             → the watch record (what was applied, what is held)
 * POST {action:"check", auto?}  → the same check on demand ("Check now"), or from a signed-in tab (auto: throttled)
 * POST {action:"apply", messageId, rate} → a HELD notice settled by a person: the figure they picked is applied
 *
 * Every rule that decides anything is in src/lib/surchargeNotice.js (pure, verify-covered). This file reads the
 * mailbox (read-only), reads and writes two estimator_kv rows, and sends a text when SURCHARGE_SMS is on.
 *  - The library row is written with a CONDITIONAL update on its stamp and re-read on a miss — never a blind
 *    overwrite of someone's edit in the Rates Library.
 *  - Two checks never run at once (the record's `checking` lock, taken conditionally).
 *  - Nothing is sent to Google; nothing is labelled, moved or replied to.
 */
import * as Gm from "./_google.js";
import { smsStatus, sendSmsByRole } from "./_sms.js";
import { isCronCall } from "./tender-inbox.js";
import { requireUser } from "./_auth.js";
import {
  SURCHARGE_ROW_KEY, SURCHARGE_LIBRARY_KEY, SURCHARGE_FIELD, SURCHARGE_VALIDITY_NAME, SURCHARGE_QUERY, SURCHARGE_LOOKBACK_DAYS, SURCHARGE_MAX,
  isSurchargeNotice, readSurchargeNotice, decideSurcharge, applySurchargeToLibrary, surchargeRecordAfter, settleHeld,
  emptySurchargeRecord, surchargeLockHeld, surchargeAutoHold, surchargeLine, surchargeSmsText, surchargeSmsOn,
} from "../src/lib/surchargeNotice.js";

export const config = { maxDuration: 60 };

const SUPABASE_URL = "https://xbmyhvrcuyapoarmchpv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Kr4dTFXhZsifAA28HmMAVQ_EDSR2DL0";
const HEADERS = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` };
const MAX_HEADERS = 20;
const WRITE_ATTEMPTS = 4;

function fromOwnOrigin(req) {
  const host = String(req.headers.host || "").toLowerCase();
  const from = String(req.headers.origin || req.headers.referer || "");
  if (!from) return null;
  try { return new URL(from).host.toLowerCase() === host; } catch { return false; }
}

/** One estimator_kv row WITH its stamp. Throws when it cannot be read — a failed read is never "no row". */
export async function readRowStamped(key, fetchImpl = fetch) {
  const r = await fetchImpl(`${SUPABASE_URL}/rest/v1/estimator_kv?key=eq.${encodeURIComponent(key)}&select=value,updated_at`, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`could not read ${key} (${r.status})`);
  const rows = await r.json();
  const row = Array.isArray(rows) ? rows[0] : null;
  return { value: row && row.value && typeof row.value === "object" ? row.value : null, stamp: row ? row.updated_at : null };
}
/** Write a row only if it still carries `stamp` (or does not exist when stamp is null). → true when this write landed. */
export async function writeRowIfUnchanged(key, value, stamp, fetchImpl = fetch) {
  const body = JSON.stringify({ key, value, updated_at: new Date().toISOString() });
  if (!stamp) {
    const ins = await fetchImpl(`${SUPABASE_URL}/rest/v1/estimator_kv`, { method: "POST", headers: { ...HEADERS, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=representation" }, body, signal: AbortSignal.timeout(10000) });
    if (!ins.ok) return false;
    const made = await ins.json().catch(() => []);
    return Array.isArray(made) && made.length > 0;
  }
  const up = await fetchImpl(`${SUPABASE_URL}/rest/v1/estimator_kv?key=eq.${encodeURIComponent(key)}&updated_at=eq.${encodeURIComponent(stamp)}`, { method: "PATCH", headers: { ...HEADERS, "Content-Type": "application/json", Prefer: "return=representation" }, body, signal: AbortSignal.timeout(10000) });
  if (!up.ok) return false;
  const changed = await up.json().catch(() => []);
  return Array.isArray(changed) && changed.length > 0;
}

const publicRecord = (rec) => ({ applied: (rec.applied || []).slice(-8), held: rec.held || [], lastNotice: rec.lastNotice || null, lastCheckAt: rec.lastCheckAt || null, lastResult: rec.lastResult || null });
export function surchargeSmsState(env = process.env) {
  const st = smsStatus(env);
  return { on: surchargeSmsOn(env), configured: st.configured, to: st.to, copyTo: st.copyTo || [] };
}

/**
 * Write `mutate(library)` onto the library row without losing anyone's edit: read with the stamp, write only if the
 * stamp still stands, read again and redo on a miss. `mutate` returns {library, ...} or null for "nothing to write".
 */
export async function updateLibrary(mutate, fetchImpl = fetch) {
  for (let i = 0; i < WRITE_ATTEMPTS; i += 1) {
    const row = await readRowStamped(SURCHARGE_LIBRARY_KEY, fetchImpl);
    if (!row.value) return { ok: false, error: "the Rates Library has not been saved to the cloud yet — open it once and the surcharge can be followed" };
    const out = mutate(row.value);
    if (!out) return { ok: true, written: false, current: row.value };
    if (await writeRowIfUnchanged(SURCHARGE_LIBRARY_KEY, out.library, row.stamp, fetchImpl)) return { ok: true, written: true, ...out };
  }
  return { ok: false, error: "the Rates Library kept changing while the surcharge was being written — nothing was changed; the next check tries again" };
}

async function sendTexts(entry, env, fetchImpl, deps) {
  if (!surchargeSmsOn(env)) return null;
  const text = surchargeSmsText(entry);
  try {
    const send = deps.sendSms || ((list) => sendSmsByRole(list, env, fetchImpl));
    const res = await send([{ role: "copy", text }, { role: "grady", text }]);
    const sent = (res || []).filter((r) => r && r.ok).length;
    return { on: true, sent, failed: (res || []).length - sent };
  } catch (e) { return { on: true, sent: 0, failed: 1, error: e.message }; }
}

export async function runSurcharge({ action = "status", by = "cron", auto = false, messageId = "", rate = null } = {}, env = process.env, fetchImpl = fetch, deps = {}) {
  const now = deps.now ? deps.now() : new Date();
  const at = now.toISOString();
  if (action === "status") {
    let rec; try { rec = (await readRowStamped(SURCHARGE_ROW_KEY, fetchImpl)).value || emptySurchargeRecord(); } catch { rec = emptySurchargeRecord(); }
    return { status: 200, body: { record: publicRecord(rec), configured: Gm.googleConfigured(env), sms: surchargeSmsState(env) } };
  }
  if (action !== "check" && action !== "apply") return { status: 400, body: { error: `unknown action ${action}` } };

  let row;
  try { row = await readRowStamped(SURCHARGE_ROW_KEY, fetchImpl); } catch (e) { return { status: 502, body: { error: `${e.message} — nothing was checked` } }; }
  const record = { ...emptySurchargeRecord(), ...(row.value || {}) };

  // ---- a held notice settled by a person
  if (action === "apply") {
    const held = (record.held || []).find((h) => h.messageId === String(messageId));
    if (!held) return { status: 404, body: { error: "That notice is not waiting — it may have been settled already." } };
    const pick = Math.round(Number(rate) * 100) / 100;
    if (!(pick > 0) || pick > SURCHARGE_MAX || !(held.figures || []).some((f) => Math.abs(f.rate - pick) < 0.005)) return { status: 400, body: { error: "Pick one of the figures the notice states." } };
    let wrote;
    try {
      wrote = await updateLibrary((lib) => applySurchargeToLibrary(lib, { ...held, rate: pick, rateQuote: held.quote, nextUpdateQuote: "" }, { at, by: `${by} (picked)`, rate: pick }), fetchImpl);
    } catch (e) { return { status: 502, body: { error: e.message } }; }
    if (!wrote.ok) return { status: 409, body: { error: wrote.error } };
    const next = settleHeld(record, held.messageId, { at, by, from: wrote.from, to: wrote.to, docId: wrote.record.id });
    try { await Gm.writeRow(SURCHARGE_ROW_KEY, next, fetchImpl); } catch (e) { return { status: 502, body: { error: `the library was updated, but the record could not be saved: ${e.message}` } }; }
    const entry = next.applied[next.applied.length - 1];
    return { status: 200, body: { action: "apply", line: surchargeLine(entry), entry, record: publicRecord(next) } };
  }

  // ---- the check
  if (!Gm.googleConfigured(env)) return { status: 503, body: { error: "Google is not configured — set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the Vercel project's Environment Variables." } };
  const stoodDown = (why) => ({ status: 200, body: { skipped: why, action: "none", record: auto ? undefined : publicRecord(record) } });
  if (auto) { const hold = surchargeAutoHold(record, now); if (hold) return stoodDown(hold); }
  if (surchargeLockHeld(record, now)) return stoodDown("another check is running");
  let tok;
  try { tok = await Gm.accessToken(env, fetchImpl); } catch (e) { return { status: e.status || 502, body: { error: e.message } }; }
  try { if (!(await writeRowIfUnchanged(SURCHARGE_ROW_KEY, { ...record, checking: { at, by } }, row.stamp, fetchImpl))) return stoodDown("another check is running"); }
  catch (e) { return { status: 502, body: { error: `could not take the surcharge record: ${e.message}` } }; }
  const finish = async (outcome) => {
    const next = surchargeRecordAfter(record, outcome, { at, by });
    try { await Gm.writeRow(SURCHARGE_ROW_KEY, next, fetchImpl); } catch { /* the lock lapses on its own; the next check reads the notices again */ }
    return next;
  };

  // 1. the notices in the mailbox that have not been read yet
  const notices = []; let read = 0; const seen = [];
  try {
    const page = await Gm.listMessages({ q: `${SURCHARGE_QUERY} newer_than:${SURCHARGE_LOOKBACK_DAYS}d`, max: MAX_HEADERS }, tok.token, fetchImpl);
    for (const h of page.messages) {
      if (record.handled && record.handled[h.id]) continue;
      const full = await Gm.readMessage(h.id, tok.token, fetchImpl); read += 1;
      if (!isSurchargeNotice(full)) { seen.push({ messageId: h.id, rate: null, issued: null, figures: [], problems: [] }); continue; }
      notices.push(readSurchargeNotice(full));
    }
  } catch (e) {
    await finish({ action: "none", notice: null, reason: "", read, error: `could not read the mailbox: ${e.message}` });
    return { status: e.status || 502, body: { error: `could not read the mailbox: ${e.message}` } };
  }

  // 2. the library's own figure, and the decision
  let lib;
  try { lib = await readRowStamped(SURCHARGE_LIBRARY_KEY, fetchImpl); } catch (e) { await finish({ action: "none", notice: null, read, error: e.message }); return { status: 502, body: { error: `${e.message} — nothing was changed` } }; }
  const current = lib.value && lib.value.global && typeof lib.value.global[SURCHARGE_FIELD] === "number" ? lib.value.global[SURCHARGE_FIELD] : null;
  const decision = decideSurcharge(notices, { current, record });
  const superseded = [...decision.superseded, ...seen.map((s) => ({ ...s, revision: false }))];
  let outcome = { ...decision, superseded, read, from: current, to: decision.notice ? decision.notice.rate : null };

  // 3. write the library (apply), or only its validity date (confirm)
  if (decision.action === "apply" || decision.action === "confirm") {
    const n = decision.notice;
    let wrote;
    try {
      wrote = await updateLibrary((cur) => {
        const has = cur.global && typeof cur.global[SURCHARGE_FIELD] === "number" ? cur.global[SURCHARGE_FIELD] : null;
        if (has != null && Math.abs(has - n.rate) < 0.005) {   // already the figure (typed by hand, or another check got there first)
          if (!n.nextUpdate || (cur.validity || {})[SURCHARGE_VALIDITY_NAME] === n.nextUpdate) return null;
          return { library: { ...cur, validity: { ...(cur.validity || {}), [SURCHARGE_VALIDITY_NAME]: n.nextUpdate }, updatedAt: at, updatedBy: "auto (inbox)" }, from: has, to: has, record: null };
        }
        return applySurchargeToLibrary(cur, n, { at });
      }, fetchImpl);
    } catch (e) { wrote = { ok: false, error: e.message }; }
    if (!wrote.ok) {
      const next = await finish({ action: "none", notice: null, superseded: [], read, error: wrote.error });   // the notice is NOT marked read: the next check takes it again
      return { status: 409, body: { error: wrote.error, record: auto ? undefined : publicRecord(next) } };
    }
    const applied = !!(wrote.written && wrote.record);
    outcome = { ...outcome, action: applied ? "apply" : "confirm", from: wrote.written ? wrote.from : current, to: n.rate, docId: applied ? wrote.record.id : null };
  }

  // 4. tell (a text only for a change or a notice that needs a look, and only when SURCHARGE_SMS is on)
  let entryForLine = null;
  if (outcome.action === "apply") entryForLine = { kind: "apply", from: outcome.from, to: outcome.to, issued: outcome.notice.issued, nextUpdate: outcome.notice.nextUpdate };
  else if (outcome.action === "confirm") entryForLine = { kind: "confirm", to: outcome.to, issued: outcome.notice.issued, nextUpdate: outcome.notice.nextUpdate };
  else if (outcome.action === "hold") entryForLine = { kind: "hold", reason: outcome.reason, issued: outcome.notice.issued };
  if (outcome.action === "apply" || outcome.action === "hold") outcome.sms = await sendTexts(entryForLine, env, fetchImpl, deps);
  const next = await finish(outcome);
  return { status: 200, body: { action: outcome.action, reason: outcome.reason || "", line: entryForLine ? surchargeLine(entryForLine) : "", read, sms: outcome.sms || null, record: auto ? undefined : publicRecord(next), changed: outcome.action === "apply" } };
}

export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  const own = fromOwnOrigin(req);
  if (req.method === "GET") {
    if (isCronCall(req)) { const out = await runSurcharge({ action: "check", by: "cron" }); res.status(out.status).json(out.body); return; }
    if (own !== true) { res.status(403).json({ error: "The portal only." }); return; }
    if (!(await requireUser(req, res))) return;
    const out = await runSurcharge({ action: "status" });
    res.status(out.status).json(out.body); return;
  }
  if (req.method !== "POST") { res.status(405).json({ error: "GET or POST" }); return; }
  if (own !== true) { res.status(403).json({ error: "The portal only." }); return; }
  if (!(await requireUser(req, res))) return;
  const body = req.body || {};
  const out = await runSurcharge({ action: body.action || "status", by: String(body.by || "manual").slice(0, 40), auto: body.auto === true, messageId: body.messageId, rate: body.rate });
  res.status(out.status).json(out.body);
}
