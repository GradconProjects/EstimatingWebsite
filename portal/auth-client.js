/* Gradcon portal — the browser half of sign-in (the server half is api/_auth.js).
 *
 * Inlined by scripts/assemble-portal.mjs into EVERY page of the portal: the shell and each app
 * (Quotes, Estimates, Rates Library, Cost Planner, AI Engine, Register). It does three things:
 *
 *   1. keeps this browser's DEVICE APPROVALS — one Supabase Auth session per portal account, in
 *      localStorage under gradcon-auth-sessions (the apps run from blob: URLs of the same origin,
 *      so they all read the same copy);
 *   2. keeps the session's access token fresh — ONE refresh at a time across every tab and frame
 *      (a Web Lock; a refresh token is single-use, and two frames spending the same one would sign
 *      the device out);
 *   3. puts that token on every call to this site's own /api/… functions (a wrapper round fetch),
 *      so no call site has to remember it, and tells the shell when the server says the device is
 *      no longer approved.
 *
 * It never talks to the database: in stage 1 the data calls are exactly what they were.
 * Pure enough to run in Node (scripts/verify.mjs hands it a fake window).
 */
(function (root) {
  "use strict";
  if (!root || root.gradconAuth) return;

  var SB_URL = "https://xbmyhvrcuyapoarmchpv.supabase.co";
  var SB_KEY = "sb_publishable_Kr4dTFXhZsifAA28HmMAVQ_EDSR2DL0";
  var STORE = "gradcon-auth-sessions";
  var PORTAL_SESSION = "gradcon-portal-session";
  var LOST = "gradcon-auth-lost";
  var LOCK = "gradcon-auth-refresh";
  var REFRESH_MARGIN_S = 300;

  var nativeFetch = root.fetch ? root.fetch.bind(root) : null;
  function ls() { try { return root.localStorage; } catch (e) { return null; } }
  function norm(e) { return String(e || "").trim().toLowerCase(); }
  function nowS() { return Date.now() / 1000; }

  function readAll() {
    try { var raw = ls() && ls().getItem(STORE); var v = raw ? JSON.parse(raw) : {}; return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
  }
  function writeAll(all) { try { ls().setItem(STORE, JSON.stringify(all)); return true; } catch (e) { return false; } }
  function currentEmail() {
    try { var s = JSON.parse(ls().getItem(PORTAL_SESSION) || "null"); return norm(s && s.currentUser); } catch (e) { return ""; }
  }
  /** The approval this browser holds for an account (blank = whoever is signed in to the portal). */
  function sessionFor(email) {
    var all = readAll(); var e = norm(email) || currentEmail();
    var s = e ? all[e] : null;
    return s && s.refresh_token ? s : null;
  }
  function approved(email) { return !!sessionFor(email); }
  function left(s) { return s && s.expires_at ? s.expires_at - nowS() : -1; }

  function keep(email, tok, extra) {
    var e = norm(email); if (!e || !tok || !tok.access_token || !tok.refresh_token) return null;
    var all = readAll(); var prev = all[e] || {};
    var s = {
      access_token: tok.access_token, refresh_token: tok.refresh_token,
      expires_at: Number(tok.expires_at) || Math.round(nowS() + (Number(tok.expires_in) || 3600)),
      user: { id: (tok.user && tok.user.id) || (prev.user && prev.user.id) || "", email: e },
      approvedAt: (extra && extra.approvedAt) || prev.approvedAt || new Date().toISOString(),
    };
    all[e] = s; writeAll(all);
    return s;
  }
  function drop(email) { var e = norm(email); var all = readAll(); if (all[e]) { delete all[e]; writeAll(all); } }

  function sb(path, init) {
    init = init || {};
    var headers = { apikey: SB_KEY, "Content-Type": "application/json" };
    if (init.bearer) headers.Authorization = "Bearer " + init.bearer;
    return nativeFetch(SB_URL + "/auth/v1/" + path, { method: init.method || "POST", headers: headers, body: init.body ? JSON.stringify(init.body) : undefined });
  }
  function withLock(fn) {
    var locks = root.navigator && root.navigator.locks;
    return locks && locks.request ? locks.request(LOCK, fn) : Promise.resolve().then(fn);
  }

  /** Refresh one account's session. Runs under the lock and re-reads first: another tab may have just done it. */
  var refreshing = {}; // one refresh per account in THIS frame; the lock makes it one across frames and tabs
  function refresh(email, force) {
    var e = norm(email) || currentEmail();
    if (refreshing[e]) return refreshing[e];
    var done = function () { delete refreshing[e]; };
    var p = Promise.resolve(refreshLocked(e, force));
    refreshing[e] = p; p.then(done, done);
    return p;
  }
  function refreshLocked(e, force) {
    return withLock(function () {
      var s = sessionFor(e);
      if (!s || !SB_URL || !nativeFetch) return null;
      if (!force && left(s) > REFRESH_MARGIN_S) return s;
      var spent = s.refresh_token;
      return sb("token?grant_type=refresh_token", { body: { refresh_token: spent } }).then(function (r) {
        if (r.ok) return r.json().then(function (j) { return keep(e, j); });
        // The service says this approval is gone (signed out elsewhere, or removed): forget it here too.
        if (r.status === 400 || r.status === 401 || r.status === 403) {
          var again = sessionFor(e);
          if (again && again.refresh_token !== spent) return again; // somebody else refreshed meanwhile
          drop(e); return null;
        }
        return left(s) > 0 ? s : null; // the service is having a moment: keep what we hold
      }, function () { return left(s) > 0 ? s : null; }); // offline: the same
    });
  }

  /** A live access token for the signed-in account, or "" when this device holds no approval for it. */
  function token(email) {
    var s = sessionFor(email);
    if (!s) return Promise.resolve("");
    if (left(s) > REFRESH_MARGIN_S) return Promise.resolve(s.access_token);
    return Promise.resolve(refresh(email, false)).then(function (r) { return r && left(r) > 0 ? r.access_token : ""; });
  }

  /** The emailed code → an approval kept on this device. → {ok} | {ok:false, error} */
  function verifyCode(email, code) {
    var e = norm(email); var c = String(code || "").replace(/\D/g, "");
    if (!e || c.length < 6) return Promise.resolve({ ok: false, error: "Enter the 6-digit code from the email." });
    if (!SB_URL || !nativeFetch) return Promise.resolve({ ok: false, error: "This copy of the portal has no sign-in service." });
    return sb("verify", { body: { type: "email", email: e, token: c } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.ok && j.access_token && j.refresh_token) { keep(e, j, { approvedAt: new Date().toISOString() }); return { ok: true }; }
        var said = j.msg || j.message || j.error_description || j.error || "";
        if (r.status === 429) return { ok: false, error: "Too many tries. Wait a minute, then enter the newest code." };
        if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 422) return { ok: false, error: "That code is not right, or it has expired. Check the newest email, or send a new code." };
        return { ok: false, error: "The code could not be checked (" + r.status + (said ? ": " + String(said).slice(0, 120) : "") + ")." };
      });
    }, function () { return { ok: false, error: "The sign-in service could not be reached. Check the connection and try again." }; });
  }

  /** scope "local": this device only · "others": every other device of the account · "global": all of them. */
  function signOut(email, scope) {
    var e = norm(email) || currentEmail(); var sc = scope === "others" || scope === "global" ? scope : "local";
    return token(e).then(function (t) {
      var done = function (ok) { if (sc !== "others") drop(e); return { ok: ok }; };
      if (!t) return done(true);
      return sb("logout?scope=" + sc, { bearer: t }).then(function (r) { return done(r.ok || r.status === 401 || r.status === 403); }, function () { return done(false); });
    });
  }

  /* ---------- the token on every /api call ---------- */
  function apiUrl(u) {
    var s = String(u || "");
    if (s.indexOf("/api/") === 0) return true;
    var origin = ""; try { origin = root.location && root.location.origin; } catch (e) {}
    return !!origin && origin !== "null" && s.indexOf(origin + "/api/") === 0;
  }
  function tellLost() {
    try { ls().setItem(LOST, String(Date.now())); } catch (e) {}
    try { if (root.dispatchEvent && root.CustomEvent) root.dispatchEvent(new root.CustomEvent("gradcon-auth-lost")); } catch (e) {}
  }
  function withToken(input, init, t) {
    if (!t) return [input, init];
    var isReq = typeof input === "object" && input && typeof input.url === "string" && typeof root.Request === "function" && input instanceof root.Request;
    var h = new root.Headers((init && init.headers) || (isReq ? input.headers : undefined));
    if (h.has("Authorization")) return [input, init];
    h.set("Authorization", "Bearer " + t);
    var next = {}; for (var k in (init || {})) next[k] = init[k];
    next.headers = h;
    return [input, next];
  }
  function apiFetch(input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    if (!apiUrl(url)) return nativeFetch(input, init);
    return token().then(function (t) {
      var a = withToken(input, init, t);
      return nativeFetch(a[0], a[1]).then(function (res) {
        if (res.status !== 401) return res;
        return res.clone().json().catch(function () { return null; }).then(function (j) {
          if (!j || j.needsSignIn !== true) return res;      // somebody else's 401 (Gmail's, a provider's)
          var replay = typeof input === "string" && (!init || init.body == null || typeof init.body === "string");
          if (!t || !replay) { tellLost(); return res; }
          // Once more with a token refreshed NOW: the one we sent may have been revoked or just run out.
          return Promise.resolve(refresh("", true)).then(function (s) {
            if (!s || s.access_token === t) { tellLost(); return res; }
            var b = withToken(input, init, s.access_token);
            return nativeFetch(b[0], b[1]).then(function (res2) { if (res2.status === 401) tellLost(); return res2; });
          });
        });
      });
    });
  }
  if (nativeFetch) root.fetch = apiFetch;

  root.gradconAuth = {
    token: token, refresh: refresh, verifyCode: verifyCode, signOut: signOut,
    session: sessionFor, approved: approved, forget: drop, keep: keep,
    LOST_KEY: LOST, STORE_KEY: STORE, nativeFetch: nativeFetch, apiUrl: apiUrl,
  };
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : null));
