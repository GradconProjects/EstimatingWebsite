/* Holcim's "Production and Transport Surcharge" notice, read from the projects@ mailbox and applied to the Rates
 * Library on its own (Boma, 10 Dec 2026: "automatically get transport and production surcharge from the email and
 * update accordingly and inform").
 *
 * Pure: no network, no DOM, no clock of its own. `api/surcharge.js` runs it; `scripts/verify.mjs` runs it in Node.
 *
 * The rules, each from the notices actually in the mailbox (Jun–Dec 2026, read 10 Dec 2026):
 *  - A notice is Holcim's own email — or a colleague's forward of it — whose subject names the Production and
 *    Transport(ation) Surcharge. Another supplier's fuel surcharge (Heidelberg's "Fuel Surcharge Adjustment") is a
 *    different charge and is never read as this one.
 *  - The figure is COPIED: "$8.14/m³" as written in a sentence about the surcharge. Never computed, never guessed.
 *    A notice whose rate sits in a picture or table (June 2026) states no figure in its text — that is HELD, with
 *    the reason, and nothing is changed. A notice with more than one figure is held too, except a REVISION that
 *    says which one is wrong ("is $4.18/m3 and NOT $14.18/m3").
 *  - The NEWEST notice governs. An older notice never overwrites a newer one, and an unreadable newest notice is
 *    never papered over with an older figure.
 *  - A move of more than 25% on the library's figure is held for one click (the June notice carried a typo that
 *    was 239% out). 25% is the supplier-document rule's own threshold (portal/rates-docs.js).
 *  - The date the next review is promised by ("communicated prior to 24/12/2026") is the figure's validity date.
 */

export const SURCHARGE_ROW_KEY = "gradcon-surcharge-watch";
export const SURCHARGE_LIBRARY_KEY = "gradcon-rates-library";
export const SURCHARGE_ROW_ID = "global::concreteSurchargePerM3";
export const SURCHARGE_FIELD = "concreteSurchargePerM3";
export const SURCHARGE_VALIDITY_NAME = "Production & transport surcharge";
export const SURCHARGE_SUPPLIER = "Holcim Australia";
export const SURCHARGE_SUPPLIER_DOMAIN = "holcim.com";
/** Gmail search for the notices; the watcher adds how far back it looks. */
export const SURCHARGE_QUERY = '{subject:"production and transport surcharge" subject:"production and transportation surcharge"}';
export const SURCHARGE_LOOKBACK_DAYS = 35;       // two fortnightly cycles and a margin
export const SURCHARGE_BIG_MOVE = 0.25;          // = RATE_DOC_BIG_MOVE in portal/rates-docs.js (verify holds the two together)
export const SURCHARGE_MAX = 60;                 // $/m³ — anything above is not a surcharge figure
export const SURCHARGE_AUTO_MIN_MS = 30 * 60 * 1000;   // a check the portal asks for on its own runs at most this often
export const SURCHARGE_LOCK_MS = 3 * 60 * 1000;
export const SURCHARGE_KEEP = 24;                // applied / held entries kept on the record
export const RATE_DOC_KEEP = 60;                 // = the library's own cap on its supplier-document records

const SUBJECT_RE = /production\s+(?:and|&)\s+transport(?:ation)?\s+surcharge/i;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const pad = (n) => String(n).padStart(2, "0");
const validDay = (y, m, d) => { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null; };
const money = (n) => `$${Number(n).toFixed(2)}`;
const round2 = (n) => Math.round(Number(n) * 100) / 100;

/** The message's text with the forward's quote marks ("> ") off and the spaces evened out, line breaks kept. */
export function noticeText(msg) {
  return String((msg && msg.body) || "")
    .replace(/\r/g, "")
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, "")
    .replace(/[   ]/g, " ")
    .replace(/[ \t]+/g, " ");
}
/** "8 December 2026" / "09 June 2026" → "2026-12-08" (null when it is not a real day). */
export function longDate(text) {
  const m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/.exec(String(text || ""));
  if (!m) return null;
  const key = m[2].toLowerCase();
  const mi = MONTHS.findIndex((n) => n === key || (key.length >= 3 && key.length <= 4 && n.startsWith(key.slice(0, 3)) && key.startsWith(n.slice(0, 3))));
  return mi < 0 ? null : validDay(Number(m[3]), mi + 1, Number(m[1]));
}
/** "24/12/2026" (day / month / year, as every Australian notice writes it) → "2026-12-24". */
export function slashDate(text) {
  const m = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(String(text || ""));
  return m ? validDay(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}
/** Is this Holcim's surcharge notice (its own email, or a forward of it)? */
export function isSurchargeNotice(msg) {
  if (!msg) return false;
  const text = noticeText(msg);
  const subjects = [String(msg.subject || ""), ...(text.match(/^Subject:.*$/gim) || [])];
  if (!subjects.some((s) => SUBJECT_RE.test(s))) return false;
  const dom = SURCHARGE_SUPPLIER_DOMAIN.replace(".", "\\.");
  const fromHolcim = new RegExp(`@(?:[a-z0-9-]+\\.)*${dom}\\b`, "i");
  if (fromHolcim.test(String(msg.from || ""))) return true;
  // a forward: the original sender is on the quoted "From:" line
  return (text.match(/^From:.*$/gim) || []).some((l) => fromHolcim.test(l));
}

/** The paragraph a figure sits in (after the quote marks are off, a paragraph of the letter is one line). */
const lineAround = (text, at) => {
  const a = text.lastIndexOf("\n", at - 1) + 1; let b = text.indexOf("\n", at); if (b < 0) b = text.length;
  return text.slice(a, b).trim();
};

/**
 * Read one notice. → {messageId, threadId, subject, receivedAt, issued, issuedText, figures:[{rate, quote, negated}],
 *   rate, rateQuote, revision, nextUpdate, nextUpdateQuote, effective, effectiveText, problems:[…]}
 * `rate` is set only when the text states exactly ONE figure for the surcharge (a figure the notice itself calls
 * wrong — "and NOT $14.18" — is not one).
 */
export function readSurchargeNotice(msg) {
  const text = noticeText(msg);
  const subject = String((msg && msg.subject) || "");
  const figures = [];
  const re = /\$\s?(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/|per)\s*m\s?(?:3|³)(?![0-9])/gi;
  let m;
  while ((m = re.exec(text))) {
    const rate = Number(m[1]);
    const quote = lineAround(text, m.index);
    const before = text.slice(Math.max(0, m.index - 14), m.index);
    const negated = /\bnot\s*$/i.test(before);
    // the sentence (or the one before it) must be about the surcharge
    const lead = text.slice(Math.max(0, m.index - 320), m.index);
    if (!/surcharge/i.test(quote) && !/surcharge/i.test(lead)) continue;
    figures.push({ rate, quote: quote.slice(0, 320), negated });
  }
  const stated = [...new Set(figures.filter((f) => !f.negated).map((f) => f.rate))];
  const problems = [];
  let rate = null, rateQuote = "";
  if (!stated.length) problems.push("the notice states no $/m³ figure in its text — the rate may be in a picture or a table");
  else if (stated.length > 1) problems.push(`the notice states more than one figure (${stated.map(money).join(", ")})`);
  else {
    rate = stated[0]; rateQuote = figures.find((f) => !f.negated && f.rate === rate).quote;
    if (!(rate > 0) || rate > SURCHARGE_MAX) { problems.push(`${money(rate)}/m³ is outside what a surcharge can be`); rate = null; }
  }
  // issued: the forwarded "Date:" line, else the letter's own date line, else the day it reached the mailbox
  const fwdDate = (text.match(/^Date:.*$/im) || [""])[0];
  const letterDate = (text.match(/^\s*\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}\s*$/m) || [""])[0];
  const received = msg && msg.date ? String(msg.date) : "";
  const issued = longDate(fwdDate) || longDate(letterDate) || (received ? received.slice(0, 10) : null);
  const nextLine = (text.match(/^.*next update:.*$/im) || text.match(/^.*next (?:rate|review)[^\n]*\d{1,2}\/\d{1,2}\/\d{4}.*$/im) || [""])[0].trim();
  const nextUpdate = slashDate(nextLine);
  const effLine = (subject.match(/effective[^\n]*/i) || text.match(/effective (?:on and )?from \d{1,2}\/\d{1,2}\/\d{4}/i) || [""])[0];
  const effective = slashDate(effLine) || longDate(effLine);
  return {
    messageId: msg && msg.id ? String(msg.id) : "", threadId: msg && msg.threadId ? String(msg.threadId) : "",
    subject: subject.replace(/^(?:\s*(?:fwd?|re)\s*:\s*)+/i, "").trim(), receivedAt: received || null,
    issued, issuedText: (longDate(fwdDate) ? fwdDate.replace(/^Date:\s*/i, "") : letterDate).trim() || null,
    figures, rate, rateQuote, revision: /\brevis(?:ion|ed)\b/i.test(subject),
    nextUpdate, nextUpdateQuote: nextUpdate ? nextLine.slice(0, 240) : "",
    effective, effectiveText: effective ? effLine.trim().slice(0, 120) : (/upcoming fortnightly period/i.test(text) ? "the upcoming fortnightly period" : ""),
    problems,
  };
}
/** The same notice forwarded by two colleagues is one notice. */
export const noticeKey = (n) => `${n.issued || "?"}|${n.rate == null ? "?" : n.rate.toFixed(2)}|${n.revision ? "r" : ""}`;
const stampOf = (n) => `${n.issued || "0000-00-00"}|${n.revision ? "1" : "0"}|${n.receivedAt || ""}`;   // a revision outranks the letter it corrects

export function emptySurchargeRecord() {
  return { version: 1, handled: {}, lastNotice: null, applied: [], held: [], lastCheckAt: null, lastResult: null, checking: null };
}
export const surchargeLockHeld = (record, now) => !!(record && record.checking && record.checking.at && (now.getTime() - Date.parse(record.checking.at)) < SURCHARGE_LOCK_MS);
export const surchargeAutoHold = (record, now) => (record && record.lastCheckAt && (now.getTime() - Date.parse(record.lastCheckAt)) < SURCHARGE_AUTO_MIN_MS ? "checked a few minutes ago" : "");

/**
 * What to do with the notices just read. → {action: "none"|"apply"|"confirm"|"hold", notice, reason, superseded:[…]}
 *  none    — nothing newer than the notice already acted on
 *  apply   — the newest notice states one clear figure that differs from the library's: write it
 *  confirm — the library already holds that figure (typed by hand): only the validity date and the record follow
 *  hold    — the newest notice cannot be read with certainty, or moves the figure by more than 25%: change nothing
 */
export function decideSurcharge(notices, { current = null, record = null } = {}) {
  const rec = record || emptySurchargeRecord();
  const list = (notices || []).filter((n) => n && n.messageId).slice().sort((a, b) => stampOf(b).localeCompare(stampOf(a)));
  if (!list.length) return { action: "none", notice: null, reason: "no notice in the mailbox", superseded: [] };
  const newest = list[0];
  const superseded = list.slice(1);
  const last = rec.lastNotice;
  if (last && last.stamp && stampOf(newest).localeCompare(last.stamp) <= 0) return { action: "none", notice: newest, reason: "nothing newer than the notice already read", superseded };
  if (last && last.key && last.key === noticeKey(newest) && newest.rate != null) return { action: "none", notice: newest, reason: "the same notice, forwarded again", superseded };
  if (newest.rate == null) return { action: "hold", notice: newest, reason: newest.problems.join("; "), superseded };
  const cur = Number(current);
  if (Number.isFinite(cur) && Math.abs(cur - newest.rate) < 0.005) return { action: "confirm", notice: newest, reason: "the library already holds this figure", superseded };
  if (Number.isFinite(cur) && cur > 0) {
    const move = (newest.rate - cur) / cur;
    if (Math.abs(move) > SURCHARGE_BIG_MOVE) return { action: "hold", notice: newest, reason: `it moves the surcharge ${move > 0 ? "up" : "down"} ${Math.round(Math.abs(move) * 100)}% (${money(cur)} to ${money(newest.rate)} per m³) — more than ${Math.round(SURCHARGE_BIG_MOVE * 100)}%, so it waits for one click`, superseded };
  }
  return { action: "apply", notice: newest, reason: "", superseded };
}

/** The local Melbourne day of an instant ("YYYY-MM-DD") — the day a rule starts from. */
export function melbourneDay(at) {
  const d = at instanceof Date ? at : new Date(at);
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
  catch { return new Date(d.getTime() + 10 * 3600 * 1000).toISOString().slice(0, 10); }
}

/**
 * The library with the notice's figure on it — the SAME three writes the Rates Library's own "Update from supplier
 * documents" makes (portal/rates-docs.js applyRateDoc): the row, its validity date, and the document record.
 * `keepOlder` is false: when the surcharge was applied by hand from a notice (27 Nov 2026) the estimator left
 * "older work keeps its figures" off, so every open project is ASKED about the new figure rather than pinned to
 * the old one. Returns {library, record, from, to, changed}; the library passed in is never mutated.
 */
export function applySurchargeToLibrary(library, notice, { at, by = "auto (inbox)", rate = null, id = null } = {}) {
  const lib = library && typeof library === "object" ? library : {};
  const to = round2(rate == null ? notice.rate : rate);
  const global = { ...(lib.global || {}) };
  const from = typeof global[SURCHARGE_FIELD] === "number" ? global[SURCHARGE_FIELD] : null;
  global[SURCHARGE_FIELD] = to;
  const validity = { ...(lib.validity && typeof lib.validity === "object" ? lib.validity : {}) };
  if (notice.nextUpdate) validity[SURCHARGE_VALIDITY_NAME] = notice.nextUpdate;
  const stamp = at || new Date().toISOString();
  const record = {
    id: id || `rd_${Date.parse(stamp).toString(36)}auto`,
    supplier: SURCHARGE_SUPPLIER, reference: notice.subject || "Production and Transport Surcharge", issued: notice.issued || null,
    validFrom: notice.effective || null, validUntil: notice.nextUpdate || null, validityQuote: notice.nextUpdateQuote || null, gst: "unknown",
    source: { kind: "mail", names: [notice.subject || "Surcharge notice"], files: [], mailIds: notice.messageId ? [notice.messageId] : [] },
    appliedAt: stamp, by, auto: true,
    keepOlder: false, keepBefore: melbourneDay(stamp),
    rows: [{ id: SURCHARGE_ROW_ID, name: SURCHARGE_VALIDITY_NAME, section: "Concrete", unit: "m3", from, to }],
    notApplied: [],
    notes: [notice.rateQuote, notice.nextUpdateQuote].filter(Boolean).map((s) => String(s).slice(0, 300)),
  };
  const docs = Array.isArray(lib.rateDocs) ? lib.rateDocs.slice() : [];
  docs.push(record);
  const next = { ...lib, global, validity, rateDocs: docs.length > RATE_DOC_KEEP ? docs.slice(docs.length - RATE_DOC_KEEP) : docs, updatedAt: stamp, updatedBy: by };
  return { library: next, record, from, to, changed: from == null || Math.abs(from - to) >= 0.005 };
}

const cap = (list) => (list.length > SURCHARGE_KEEP ? list.slice(list.length - SURCHARGE_KEEP) : list);
const brief = (n) => ({ messageId: n.messageId, subject: n.subject, issued: n.issued, issuedText: n.issuedText, rate: n.rate, nextUpdate: n.nextUpdate, effectiveText: n.effectiveText, revision: !!n.revision, quote: n.rateQuote || "", figures: n.figures.map((f) => ({ rate: f.rate, negated: !!f.negated })) });

/**
 * The watch record after a check. `outcome` = {action, notice, reason, superseded, from, to, by, at, docId, smsSent}.
 * Every notice read is remembered (never read twice); an applied or held notice is listed for the dashboard.
 */
export function surchargeRecordAfter(record, outcome, { at, by = "cron" } = {}) {
  const rec = { ...emptySurchargeRecord(), ...(record || {}) };
  const handled = { ...(rec.handled || {}) };
  const stamp = at || new Date().toISOString();
  const note = (n, how) => { if (n && n.messageId) handled[n.messageId] = { at: stamp, outcome: how, key: noticeKey(n) }; };
  (outcome.superseded || []).forEach((n) => { if (!handled[n.messageId]) note(n, "superseded"); });
  let applied = rec.applied || [], held = rec.held || [], lastNotice = rec.lastNotice;
  const n = outcome.notice;
  if (n && (outcome.action === "apply" || outcome.action === "confirm")) {
    note(n, outcome.action === "apply" ? "applied" : "confirmed");
    applied = cap([...applied, { id: `sa_${Date.parse(stamp).toString(36)}`, at: stamp, by, kind: outcome.action, from: outcome.from == null ? null : outcome.from, to: outcome.to == null ? n.rate : outcome.to, docId: outcome.docId || null, ...brief(n) }]);
    held = held.filter((h) => h.messageId !== n.messageId && !(h.issued && n.issued && h.issued <= n.issued));   // a held notice a newer one has overtaken is settled
    lastNotice = { stamp: stampOf(n), key: noticeKey(n), issued: n.issued, rate: outcome.to == null ? n.rate : outcome.to, messageId: n.messageId, nextUpdate: n.nextUpdate || null };
  } else if (n && outcome.action === "hold") {
    note(n, "held");
    if (!held.some((h) => h.messageId === n.messageId)) held = cap([...held, { id: `sh_${Date.parse(stamp).toString(36)}`, at: stamp, reason: outcome.reason || "", current: outcome.from == null ? null : outcome.from, ...brief(n) }]);
    lastNotice = { stamp: stampOf(n), key: noticeKey(n), issued: n.issued, rate: null, messageId: n.messageId, nextUpdate: n.nextUpdate || null, held: true };
  }
  else if (n && outcome.action === "none" && !handled[n.messageId]) note(n, "seen");   // a second forward of a notice already acted on, or an older one
  const keys = Object.keys(handled);
  if (keys.length > 200) keys.sort((a, b) => String(handled[a].at).localeCompare(String(handled[b].at))).slice(0, keys.length - 200).forEach((k) => { delete handled[k]; });
  return { ...rec, handled, applied, held, lastNotice, checking: null, lastCheckAt: stamp, lastResult: { at: stamp, by, action: outcome.action, reason: outcome.reason || "", read: outcome.read || 0, error: outcome.error || null, sms: outcome.sms || null } };
}
/** A held notice settled by hand: the figure a person picked was applied. */
export function settleHeld(record, messageId, entry) {
  const rec = { ...emptySurchargeRecord(), ...(record || {}) };
  const h = (rec.held || []).find((x) => x.messageId === messageId);
  if (!h) return rec;
  return { ...rec, held: rec.held.filter((x) => x.messageId !== messageId), applied: cap([...(rec.applied || []), { ...h, ...entry, kind: "apply", picked: true }]), lastNotice: rec.lastNotice && rec.lastNotice.messageId === messageId ? { ...rec.lastNotice, rate: entry.to, held: false } : rec.lastNotice };
}

const dayWords = (iso) => { if (!iso) return ""; const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1].slice(0, 1).toUpperCase()}${MONTHS[m - 1].slice(1, 3)} ${y}`; };
/** One plain line for the dashboard, the library and a text — every word from the notice and the library's own figure. */
export function surchargeLine(entry) {
  if (!entry) return "";
  const when = entry.issued ? ` (Holcim's notice of ${dayWords(entry.issued)})` : "";
  const next = entry.nextUpdate ? ` Next review by ${dayWords(entry.nextUpdate)}.` : "";
  if (entry.kind === "confirm") return `Holcim production & transport surcharge confirmed at ${money(entry.to)} per m3${when}.${next}`;
  if (entry.kind === "apply") return `Holcim production & transport surcharge ${entry.from == null ? "set to" : entry.to < entry.from ? "down to" : "up to"} ${money(entry.to)} per m3${entry.from == null ? "" : ` (was ${money(entry.from)})`}${when}. The Rates Library is updated and Quotes follows.${next}`;
  return `Holcim's surcharge notice${entry.issued ? ` of ${dayWords(entry.issued)}` : ""} needs a look: ${entry.reason || "it could not be read"}. Nothing was changed.`;
}
/** Texts are plain GSM characters, one or two segments. */
export function surchargeSmsText(entry) {
  return surchargeLine(entry).replace(/[^\x20-\x7e]/g, (c) => (c === "’" || c === "‘" ? "'" : c === "—" || c === "–" ? "-" : "")).slice(0, 300);
}
export const surchargeSmsOn = (env) => /^(1|on|true|yes)$/i.test(String((env && env.SURCHARGE_SMS) || "").trim());
