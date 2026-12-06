/**
 * The Cost per m² tab's two readings, in the browser (read-only): every past takeoff's slabs and every past quote's
 * priced slabs. Nothing here writes. `deps` is the test seam.
 */
import { readAllTakeoffs } from "./estimatesRead.js";
import { readQuoteSummariesDetailed } from "./projects.js";
import { slabFacts, pricedSlabs } from "./easyQuote.js";

export async function loadEasyData(projects, liveRates, deps = {}) {
  const problems = [];
  let takeoffs = [];
  try { takeoffs = await (deps.readAllTakeoffs || readAllTakeoffs)(); } catch { problems.push("The past takeoffs could not be read."); }
  let quotes = [];
  try {
    const keys = (projects || []).map((p) => p && p.storageKey).filter(Boolean);
    if (keys.length) {
      const res = await (deps.readSummaries || readQuoteSummariesDetailed)(keys);
      quotes = Object.values((res && res.map) || {});
      if (res && res.failed && res.failed.length) problems.push(`${res.failed.length} past quote${res.failed.length === 1 ? "" : "s"} could not be read — the price check uses the rest.`);
    }
  } catch { problems.push("The past quotes could not be read."); }
  return { facts: slabFacts(takeoffs), priced: pricedSlabs(quotes, liveRates), takeoffs: takeoffs.length, quotes: quotes.length, problems };
}
