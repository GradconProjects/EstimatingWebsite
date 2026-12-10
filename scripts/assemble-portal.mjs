#!/usr/bin/env node
/**
 * Runs as a postbuild step (see package.json's "build" script) — folds the
 * just-built Quotes app (dist/index.html + its JS/CSS bundle) and the two
 * self-contained vanilla-JS tools (portal/estimates-app.html, portal/
 * cost-planner.html) into portal/portal-shell.html (the login + tab-
 * switching shell), then overwrites dist/index.html with the result. Vercel
 * serves whatever ends up in dist/, so this makes the single deployed URL
 * the full combined portal (login → Cost Planner / Quotes / Estimates tabs)
 * instead of just the bare Quotes SPA vite build produces on its own.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const distDir = path.join(root, "dist");
const shellPath = path.join(root, "portal", "portal-shell.html");
const estimatesPath = path.join(root, "portal", "estimates-app.html");
const costPlannerPath = path.join(root, "portal", "cost-planner.html");
const ratesLibraryPath = path.join(root, "portal", "rates-library.html");
const aiEnginePath = path.join(root, "portal", "ai-engine.html");
const registerPath = path.join(root, "portal", "register.html");
const outPath = path.join(distDir, "index.html");

// --- Inline the built React app (Quotes) into one self-contained document ---
let quotesHtml = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
const assetsDir = path.join(distDir, "assets");
const cssFile = fs.readdirSync(assetsDir).find((f) => f.endsWith(".css"));
// The ENTRY bundle is whichever file vite's index.html actually loads — never
// "the first .js in assets/": a lazily-loaded chunk (see below) sits in the
// same folder and picking that would inline the wrong file without a word.
const entryMatch = quotesHtml.match(/<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/);
if (!entryMatch) throw new Error("could not find the entry <script src=\"/assets/…\"> in dist/index.html");
const jsFile = entryMatch[1];
const css = fs.readFileSync(path.join(assetsDir, cssFile), "utf8");
let js = fs.readFileSync(path.join(assetsDir, jsFile), "utf8");

/* --- Lazily-loaded chunks ---------------------------------------------------
 * Any other .js in assets/ is a chunk the entry pulls in on demand with a
 * dynamic import() (today: the PDF renderer, lib/pdfToImages.js). Vite emits
 * that as `import("./chunk-hash.js")`, resolved against the importing module's
 * URL — which, once this bundle is inlined and run from a blob: URL inside the
 * portal, is a blob: URL that a relative path cannot resolve against
 * (measured: "Failed to resolve module specifier"). `location.origin` inside
 * that iframe IS the real site origin (blob: URLs inherit their creator's), so
 * an absolute `origin + "/assets/chunk-hash.js"` loads fine, and Vercel serves
 * dist/assets/ as-is. The chunk file stays where vite put it.
 *
 * Every step is asserted so a build can only ever succeed with a working lazy
 * path — never with a silently broken one:
 *   - a chunk that itself imports another module could not run from a URL its
 *     imports don't resolve against, so it must be self-contained;
 *   - the entry must reference each chunk exactly once, as the literal
 *     `import("./<file>")` this rewrite targets (vite.config.js turns the
 *     preload helper off precisely so it takes that plain form). */
/* Modes (environment variables, all optional — see scripts/build-download.mjs):
 *   PORTAL_STANDALONE=1  the output is ONE file with nothing to fetch: lazy
 *                        chunks are embedded (base64) and served to import()
 *                        from a blob: URL made on demand — the downloadable
 *                        copy, which runs from file:// where "/assets" is
 *                        meaningless.
 *   PORTAL_OFFLINE=1     the vanilla apps' cloud constants are blanked so the
 *                        copy never talks to Supabase (Quotes is built with
 *                        the VITE_SUPABASE_* vars empty for the same effect,
 *                        and that is asserted below).
 *   PORTAL_OUT=<path>    where to write (default dist/index.html).
 *   PORTAL_STAMP_SUFFIX  appended to the build stamp, e.g. " · download". */
const STANDALONE = process.env.PORTAL_STANDALONE === "1";
const OFFLINE = process.env.PORTAL_OFFLINE === "1";
const outPathFinal = process.env.PORTAL_OUT ? path.resolve(process.env.PORTAL_OUT) : outPath;

// The Estimates 3D viewer bundle (vite.3d.config.js) is NOT a Quotes chunk:
// the Estimates document loads it itself — from /assets on the hosted portal,
// embedded (base64 → blob: URL) in the standalone/offline copies.
const THREE_BUNDLE = "estimates-3d.js";
const threeBundlePath = path.join(assetsDir, THREE_BUNDLE);
if (!fs.existsSync(threeBundlePath)) throw new Error(`dist/assets/${THREE_BUNDLE} is missing — run "vite build --config vite.3d.config.js" after the main build`);
const threeBundleSrc = fs.readFileSync(threeBundlePath, "utf8");
if (!/GradconThree/.test(threeBundleSrc)) throw new Error(`dist/assets/${THREE_BUNDLE} does not define GradconThree`);
// The quality-check bundle (vite.qa.config.js) for the AI Engine: fetched on
// demand from /assets like the 3D viewer; asserted so a build cannot ship an
// AI Engine whose Quality checks tab has nothing to run.
const QA_BUNDLE = "gradcon-qa.js";
const qaBundlePath = path.join(assetsDir, QA_BUNDLE);
if (!fs.existsSync(qaBundlePath)) throw new Error(`dist/assets/${QA_BUNDLE} is missing — run "vite build --config vite.qa.config.js" after the main build`);
if (!/GradconQA/.test(fs.readFileSync(qaBundlePath, "utf8"))) throw new Error(`dist/assets/${QA_BUNDLE} does not define GradconQA`);
const chunkFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith(".js") && f !== jsFile && f !== THREE_BUNDLE && f !== QA_BUNDLE);
const embeddedChunks = [];
for (const chunk of chunkFiles) {
  const chunkSrc = fs.readFileSync(path.join(assetsDir, chunk), "utf8");
  if (/(^|[;\s}])import\s*["'][^"']+["']|\bfrom\s*["']\.\/[^"']+["']/.test(chunkSrc)) {
    throw new Error(`chunk ${chunk} imports another module — it can't be loaded from an absolute URL on its own`);
  }
  const literal = `import("./${chunk}")`;
  const occurrences = js.split(literal).length - 1;
  if (occurrences !== 1) {
    throw new Error(`expected exactly one ${literal} in ${jsFile}, found ${occurrences} — the lazy-load rewrite would be wrong`);
  }
  if (STANDALONE) {
    js = js.replace(literal, () => `import(/* @vite-ignore */ window.__gradconChunkUrl(${JSON.stringify(chunk)}))`);
    embeddedChunks.push({ chunk, b64: Buffer.from(chunkSrc, "utf8").toString("base64") });
    console.log(`Lazy chunk ${chunk} (${(chunkSrc.length / 1024).toFixed(0)} KB) embedded for the standalone copy`);
  } else {
    js = js.replace(literal, () => `import(/* @vite-ignore */ location.origin + "/assets/${chunk}")`);
    console.log(`Lazy chunk kept at /assets/${chunk} (${(chunkSrc.length / 1024).toFixed(0)} KB), import rewritten to an absolute URL`);
  }
}
// The project's own cloud URL, taken from the Estimates app's constant — the
// one string that must not survive an offline build anywhere. (The
// supabase-js library inside the Quotes bundle mentions "supabase.co" in its
// own code, so the domain alone is no test.)
const projectUrlMatch = fs.readFileSync(estimatesPath, "utf8").match(/const SUPABASE_URL = "(https:\/\/[^"]+)";/);
const PROJECT_URL = projectUrlMatch ? projectUrlMatch[1] : null;
if (OFFLINE && PROJECT_URL && js.includes(PROJECT_URL)) {
  throw new Error("PORTAL_OFFLINE=1 but the Quotes bundle still carries the project's Supabase URL — build it with .env.local out of the way");
}

// The bundle can contain a literal "</script" substring inside a string/regex
// literal — embedded raw inside a real <script> tag, the HTML parser (not
// the JS parser) treats that as the tag's actual close, truncating the
// script and spilling the rest as visible text. `\/` is a no-op escape
// inside a JS string/regex literal, so this is semantically identical JS
// but can't prematurely close the tag.
js = js.replace(/<\/script/gi, "<\\/script");

// Replacer FUNCTIONS, not template-literal strings: String.replace() treats
// $&, $`, $', $$, $<n> as special patterns *inside a string replacement* —
// with hundreds of KB of minified JS interpolated in, a coincidental "$"
// followed by a backtick/quote/digit/& is near-guaranteed, silently
// splicing fragments of the surrounding document into the bundle. A
// function replacer returns its value literally, with no substitution.
// Standalone: the chunk payloads and the helper that turns one into a blob:
// module URL go in BEFORE the module script, so they exist when it runs.
// A blob: module import works from any document, file:// included.
const chunkPrelude = embeddedChunks.length
  ? embeddedChunks.map(({ chunk, b64 }) => `<script type="text/plain" id="gradcon-chunk-${chunk}">${b64}</script>`).join("\n") +
    `\n<script>window.__gradconChunkUrl=function(n){var c=window.__gradconChunkUrls=window.__gradconChunkUrls||{};if(c[n])return c[n];var raw=atob(document.getElementById("gradcon-chunk-"+n).textContent.trim());var b=new Uint8Array(raw.length);for(var i=0;i<raw.length;i++)b[i]=raw.charCodeAt(i);return c[n]=URL.createObjectURL(new Blob([b],{type:"text/javascript"}));};</script>\n`
  : "";
quotesHtml = quotesHtml
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace(/<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/, () => `${chunkPrelude}<script type="module">${js}</script>`);

// Positive check: confirm both tags were actually replaced with inlined
// content (not just that "/assets" is absent — the bundle can coincidentally
// contain that substring as inert string data inside unrelated dead code).
const headStart = quotesHtml.slice(0, 300 + chunkPrelude.length);
if (!/<script type="module">\s*\S/.test(headStart)) {
  throw new Error("script tag doesn't look inlined — check manually:\n" + headStart.slice(0, 300));
}
if (!quotesHtml.includes(`<style>${css.slice(0, 40)}`)) {
  throw new Error("style tag doesn't look inlined — css not found where expected");
}

// --- Estimates and Cost Planner are already self-contained, embed verbatim ---
let estimatesHtml = fs.readFileSync(estimatesPath, "utf8");
// The Estimates app keeps its pure, Node-testable modules in sibling files
// (estimates-schema.js: schema version, migration, raw backup). They are
// inlined here so the app stays ONE self-contained document that runs from
// a blob: URL. Asserted: a missing inline would ship an app that throws on
// its first function call.
{
  const inlineTag = /<script src="estimates-schema\.js"><\/script>/;
  if (!inlineTag.test(estimatesHtml)) throw new Error("estimates-app.html no longer loads estimates-schema.js — inline step out of date");
  const schemaSrc = fs.readFileSync(path.join(root, "portal", "estimates-schema.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  estimatesHtml = estimatesHtml.replace(inlineTag, () => `<script>${schemaSrc}</script>`);
  // estimates-orders.js: procurement rounding, order schedule, pour schedule,
  // reconciliation — same pure-module contract, same inline step.
  const ordersTag = /<script src="estimates-orders\.js"><\/script>/;
  if (!ordersTag.test(estimatesHtml)) throw new Error("estimates-app.html no longer loads estimates-orders.js — inline step out of date");
  const ordersSrc = fs.readFileSync(path.join(root, "portal", "estimates-orders.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  estimatesHtml = estimatesHtml.replace(ordersTag, () => `<script>${ordersSrc}</script>`);
  // estimates-scope.js: the Scope finder's checklist logic (merge, compare
  // with the takeoff, progress) — same pure-module contract, same inline step.
  const scopeTag = /<script src="estimates-scope\.js"><\/script>/;
  if (!scopeTag.test(estimatesHtml)) throw new Error("estimates-app.html no longer loads estimates-scope.js — inline step out of date");
  const scopeSrc = fs.readFileSync(path.join(root, "portal", "estimates-scope.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  estimatesHtml = estimatesHtml.replace(scopeTag, () => `<script>${scopeSrc}</script>`);
  // estimates-basis.js: "Compile assumptions" — what was measured, assumed and
  // excluded, compiled from the takeoff (same pure-module contract).
  const basisTag = /<script src="estimates-basis\.js"><\/script>/;
  if (!basisTag.test(estimatesHtml)) throw new Error("estimates-app.html no longer loads estimates-basis.js — inline step out of date");
  const basisSrc = fs.readFileSync(path.join(root, "portal", "estimates-basis.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  estimatesHtml = estimatesHtml.replace(basisTag, () => `<script>${basisSrc}</script>`);
  // Estimates 2.0 workspace (phase 2): three files of its own — the pure logic
  // (estimates-v2.js, run in Node by verify.mjs), the screen half
  // (estimates-v2-ui.js, AFTER the page's own script: it reads the page's
  // globals) and the skin (estimates-v2.css, AFTER the page's styles: it
  // re-tokens the blueprint rules). Opt-in at run time (preference estUiV2);
  // removing the three tags and files removes the workspace.
  const v2Tag = /<script src="estimates-v2\.js"><\/script>/;
  const v2UiTag = /<script src="estimates-v2-ui\.js"><\/script>/;
  const v2CssTag = /<link rel="stylesheet" href="estimates-v2\.css">/;
  if (!v2Tag.test(estimatesHtml) || !v2UiTag.test(estimatesHtml) || !v2CssTag.test(estimatesHtml)) throw new Error("estimates-app.html no longer loads the three Estimates 2.0 files — inline step out of date");
  if (estimatesHtml.search(v2UiTag) < estimatesHtml.lastIndexOf("setInterval(syncFromCloud")) throw new Error("estimates-v2-ui.js must load AFTER the Estimates page's own script");
  const v2Src = fs.readFileSync(path.join(root, "portal", "estimates-v2.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  const v2UiSrc = fs.readFileSync(path.join(root, "portal", "estimates-v2-ui.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  const v2Css = fs.readFileSync(path.join(root, "portal", "estimates-v2.css"), "utf8").replace(/<\/style/gi, "<\\/style");
  estimatesHtml = estimatesHtml.replace(v2Tag, () => `<script>${v2Src}</script>`);
  estimatesHtml = estimatesHtml.replace(v2UiTag, () => `<script data-estimates-v2>${v2UiSrc}</script>`);
  estimatesHtml = estimatesHtml.replace(v2CssTag, () => `<style data-estimates-v2>${v2Css}</style>`);
  estimatesHtml = estimatesHtml.replaceAll("__BUILD_STAMP__", buildStamp() + (process.env.PORTAL_STAMP_SUFFIX || ""));
  // 3D viewer bundle: the hosted portal fetches /assets/estimates-3d.js on
  // demand (nothing embedded, the page stays small); a standalone copy has
  // no /assets to fetch from, so the bundle rides inside the document as
  // base64 and becomes a blob: URL the first time a 3D view opens.
  const threeTag = "<!-- __GRADCON_3D_BUNDLE__ -->";
  if (!estimatesHtml.includes(threeTag)) throw new Error("estimates-app.html has no __GRADCON_3D_BUNDLE__ placeholder — 3D embed step out of date");
  if (STANDALONE) {
    const b64 = Buffer.from(threeBundleSrc, "utf8").toString("base64");
    estimatesHtml = estimatesHtml.replace(threeTag, () => `<script type="text/plain" id="gradcon-3d-bundle">${b64}</script>`);
    console.log(`3D viewer bundle (${(threeBundleSrc.length / 1024).toFixed(0)} KB) embedded in the Estimates app for the standalone copy`);
  } else {
    estimatesHtml = estimatesHtml.replace(threeTag, () => "");
    console.log(`3D viewer bundle kept at /assets/${THREE_BUNDLE} (${(threeBundleSrc.length / 1024).toFixed(0)} KB), loaded on demand`);
  }
  console.log(`Inlined portal/estimates-schema.js (${(schemaSrc.length / 1024).toFixed(0)} KB) and portal/estimates-orders.js (${(ordersSrc.length / 1024).toFixed(0)} KB) into the Estimates app`);
}
let costPlannerHtml = fs.readFileSync(costPlannerPath, "utf8");
let ratesLibraryHtml = fs.readFileSync(ratesLibraryPath, "utf8");
{
  // rates-docs.js: the supplier-document logic (row list, mapping, apply,
  // validity alarm) — the same pure-module contract as estimates-scope.js:
  // inlined here, run in Node by scripts/verify.mjs.
  const rdTag = /<script src="rates-docs\.js"><\/script>/;
  if (!rdTag.test(ratesLibraryHtml)) throw new Error("rates-library.html no longer loads rates-docs.js — inline step out of date");
  const rdSrc = fs.readFileSync(path.join(root, "portal", "rates-docs.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  ratesLibraryHtml = ratesLibraryHtml.replace(rdTag, () => `<script>${rdSrc}</script>`);
}
let aiEngineHtml = fs.readFileSync(aiEnginePath, "utf8").replaceAll("__BUILD_STAMP__", buildStamp() + (process.env.PORTAL_STAMP_SUFFIX || ""));
if (!/const AI_TYPES = \[/.test(aiEngineHtml)) throw new Error("ai-engine.html has no AI_TYPES mirror — the AI Engine cannot propose element types");
// The Register (tile 08) loads its built-in seed from portal/register-seed.js, inlined here the
// way estimates-schema.js is, so the app runs from a blob: URL with nothing to fetch.
let registerHtml = fs.readFileSync(registerPath, "utf8");
{
  const seedTag = /<script src="register-seed\.js"><\/script>/;
  if (!seedTag.test(registerHtml)) throw new Error("register.html no longer loads register-seed.js — inline step out of date");
  const seedSrc = fs.readFileSync(path.join(root, "portal", "register-seed.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  if (!/const REGISTER_SEED = /.test(seedSrc)) throw new Error("register-seed.js defines no REGISTER_SEED");
  registerHtml = registerHtml.replace(seedTag, () => `<script>${seedSrc}</script>`);
  console.log(`Inlined portal/register-seed.js (${(seedSrc.length / 1024).toFixed(0)} KB) into the Register app`);
}
if (OFFLINE) {
  // The vanilla apps carry their cloud constants inline. Blank them so the
  // offline copy never reaches out; each app already treats a failed fetch
  // as "use what is stored locally". Asserted so a renamed constant cannot
  // ship a copy that quietly still syncs.
  const blank = (html, name) => {
    const re = /const SUPABASE_(URL|ANON_KEY) = "[^"]*";/g;
    const n = (html.match(re) || []).length;
    if (n === 0) return html;
    const out = html.replace(re, (m, which) => `const SUPABASE_${which} = "";`);
    console.log(`Offline: blanked ${n} cloud constant(s) in ${name}`);
    return out;
  };
  estimatesHtml = blank(estimatesHtml, "estimates-app.html");
  costPlannerHtml = blank(costPlannerHtml, "cost-planner.html");
  ratesLibraryHtml = blank(ratesLibraryHtml, "rates-library.html");
  aiEngineHtml = blank(aiEngineHtml, "ai-engine.html");
  registerHtml = blank(registerHtml, "register.html");
  for (const [name, html] of [["estimates", estimatesHtml], ["cost-planner", costPlannerHtml], ["rates-library", ratesLibraryHtml], ["ai-engine", aiEngineHtml], ["register", registerHtml]]) {
    if (PROJECT_URL && html.includes(PROJECT_URL)) throw new Error(`offline copy: ${name} still references the project's Supabase URL`);
  }
}

/* --- Sign-in: every page carries portal/auth-client.js ------------------------
 * The device approval, the token refresh and the wrapper that puts the session's token on every
 * call to this site's /api functions (api/_auth.js is the server half). It goes in as the FIRST
 * script of each page, so it is in place before any code of the page can call fetch. Asserted:
 * a page that shipped without it would have its server calls refused once sign-in is enforced. */
const authClientSrc = (() => {
  let src = fs.readFileSync(path.join(root, "portal", "auth-client.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  if (!/root\.gradconAuth = \{/.test(src)) throw new Error("auth-client.js defines no gradconAuth");
  if (OFFLINE) {
    const n = (src.match(/var SB_(URL|KEY) = "[^"]*";/g) || []).length;
    if (n !== 2) throw new Error("auth-client.js: the two cloud constants were not found for the offline copy");
    src = src.replace(/var SB_(URL|KEY) = "[^"]*";/g, (m, which) => `var SB_${which} = "";`);
  }
  return src;
})();
const withAuthClient = (html, name) => {
  const at = html.search(/<script[\s>]/i);
  if (at < 0) throw new Error(`${name}: no <script> to put the sign-in client before`);
  const out = html.slice(0, at) + `<script data-gradcon-auth>\n${authClientSrc}\n</script>\n` + html.slice(at);
  if ((out.match(/<script data-gradcon-auth>/g) || []).length !== 1) throw new Error(`${name}: the sign-in client is not in the page exactly once`);
  return out;
};
quotesHtml = withAuthClient(quotesHtml, "quotes");
estimatesHtml = withAuthClient(estimatesHtml, "estimates-app.html");
costPlannerHtml = withAuthClient(costPlannerHtml, "cost-planner.html");
ratesLibraryHtml = withAuthClient(ratesLibraryHtml, "rates-library.html");
aiEngineHtml = withAuthClient(aiEngineHtml, "ai-engine.html");
registerHtml = withAuthClient(registerHtml, "register.html");
console.log(`Sign-in client (${(authClientSrc.length / 1024).toFixed(1)} KB) placed first in the six app pages and the shell`);

const quotesB64 = Buffer.from(quotesHtml, "utf8").toString("base64");
const estimatesB64 = Buffer.from(estimatesHtml, "utf8").toString("base64");
const costPlannerB64 = Buffer.from(costPlannerHtml, "utf8").toString("base64");
const ratesLibraryB64 = Buffer.from(ratesLibraryHtml, "utf8").toString("base64");
const aiEngineB64 = Buffer.from(aiEngineHtml, "utf8").toString("base64");
const registerB64 = Buffer.from(registerHtml, "utf8").toString("base64");

/* A visible build stamp. Without one, "am I on the latest version?" is
 * unanswerable from the browser — the portal is one 5 MB HTML file whose apps
 * are base64 payloads, so nothing on screen reveals which build is running and
 * a stale tab looks exactly like a fresh one. Vercel exposes the commit it
 * built from; locally, fall back to asking git. */
function buildStamp() {
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7)
    || (() => { try { return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "local"; } })();
  return `${sha} · ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
const stamp = buildStamp() + (process.env.PORTAL_STAMP_SUFFIX || "");

let shell = fs.readFileSync(shellPath, "utf8");
// Grady's mate (portal/mate.js — pure, verify-covered) is inlined into the shell the way
// estimates-schema.js is into Estimates, so the page stays one self-contained document.
{
  const mateTag = /<script src="mate\.js"><\/script>/;
  if (!mateTag.test(shell)) throw new Error("portal-shell.html no longer loads mate.js — inline step out of date");
  const mateSrc = fs.readFileSync(path.join(root, "portal", "mate.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  if (!/function mateReaction\(/.test(mateSrc)) throw new Error("mate.js defines no mateReaction");
  shell = shell.replace(mateTag, () => `<script>\n${mateSrc}\n</script>`);
  console.log(`Inlined portal/mate.js (${(mateSrc.length / 1024).toFixed(0)} KB) into the portal shell`);
  // His four poses (portal/mate/<pose>.png, cut out of the illustration Grady sent) ride along as data URLs.
  let poseBytes = 0;
  for (const pose of ["stand", "point", "thumbs", "arms", "hips", "kneel", "clipboard", "wave"]) {
    const tag = `__MATE_POSE_${pose.toUpperCase()}__`;
    if (!shell.includes(tag)) throw new Error(`portal-shell.html has no ${tag} placeholder — mate pose step out of date`);
    const webp = fs.readFileSync(path.join(root, "portal", "mate", `${pose}.webp`));
    if (webp.length < 1000 || webp.toString("ascii", 0, 4) !== "RIFF" || webp.toString("ascii", 8, 12) !== "WEBP") throw new Error(`portal/mate/${pose}.webp is not a WebP`);
    poseBytes += webp.length;
    shell = shell.replace(tag, () => `data:image/webp;base64,${webp.toString("base64")}`);
  }
  console.log(`Inlined the eight mate poses (${(poseBytes / 1024).toFixed(0)} KB of WebP) into the portal shell`);
}
shell = withAuthClient(shell, "portal-shell.html");
shell = shell
  .replace("__QUOTES_B64__", quotesB64)
  .replace("__ESTIMATES_B64__", estimatesB64)
  .replace("__COSTPLANNER_B64__", costPlannerB64)
  .replace("__RATESLIBRARY_B64__", ratesLibraryB64)
  .replace("__AIENGINE_B64__", aiEngineB64)
  .replace("__REGISTER_B64__", registerB64)
  .replaceAll("__BUILD_STAMP__", stamp);

// Which deployment this is, so a copy that is NOT the live site can say so (the shell's
// "not the live site" check). Vercel names the environment and the project's production
// domain at build time; a local build is neither a preview nor off the live host.
{
  const deployEnv = String(process.env.VERCEL_ENV || "");
  const prodHost = String(process.env.GRADCON_PROD_HOST || process.env.VERCEL_PROJECT_PRODUCTION_URL || "estimating-website.vercel.app")
    .replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(prodHost)) throw new Error(`The production host "${prodHost}" is not a host name`);
  for (const tag of ["__DEPLOY_ENV__", "__PROD_HOST__"]) if (!shell.includes(`"${tag}"`)) throw new Error(`portal-shell.html has no ${tag} placeholder — live-site check out of date`);
  shell = shell.replaceAll("__DEPLOY_ENV__", /^[a-z]+$/.test(deployEnv) ? deployEnv : "").replaceAll("__PROD_HOST__", prodHost);
  console.log(`Deployment: ${deployEnv || "local"} · live site ${prodHost}`);
}

fs.mkdirSync(path.dirname(outPathFinal), { recursive: true });
fs.writeFileSync(outPathFinal, shell);
// The bare commit, readable from any origin (vercel.json sets the CORS header): a frozen
// deployment address asks the live site for this to learn that it is behind.
fs.writeFileSync(path.join(path.dirname(outPathFinal), "build.txt"), stamp.split(" ")[0] + "\n");
console.log("Build stamp:", stamp);
console.log("Assembled combined portal at", outPathFinal, "-", (fs.statSync(outPathFinal).size / 1024 / 1024).toFixed(2), "MB");
