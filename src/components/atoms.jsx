import { useEffect, useState } from "react";
import { Loader2, Check, AlertTriangle, ArrowUp, ArrowDown, X } from "lucide-react";
import { defaultSortDir } from "../lib/projectSort.js";

const STATUS_MAP = {
  loading: { icon: Loader2, text: "Loading…", cls: "text-neutral-400", spin: true },
  saving: { icon: Loader2, text: "Saving…", cls: "text-amber-600", spin: true },
  saved: { icon: Check, text: "Saved", cls: "text-emerald-600", spin: false },
  // a remembered copy is on screen while the cloud's is being read: not yet known to be the saved one
  syncing: { icon: Loader2, text: "Checking the cloud…", cls: "text-neutral-500", spin: true },
  // a status this badge does not know is never called "Saved"
  unknown: { icon: Loader2, text: "Checking…", cls: "text-neutral-400", spin: false },
  error: { icon: AlertTriangle, text: "Not saved to the cloud — retrying…", cls: "text-red-600", spin: false },
  unavailable: { icon: AlertTriangle, text: "No local storage — changes won't survive a refresh", cls: "text-amber-600", spin: false },
};

export function SaveBadge({ status }) {
  const m = STATUS_MAP[status] || STATUS_MAP.unknown;
  const Icon = m.icon;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${m.cls}`}>
      <Icon size={13} className={m.spin ? "animate-spin" : ""} />
      {m.text}
    </span>
  );
}

/** A margin cell: shows a whole / half PERCENT, stores a FRACTION (0.25) or undefined for blank —
 * the one place the "type 25 for 25%" conversion lives (CLAUDE.md costing rule 3). */
export function PctInput({ value, onChange, placeholder = "—", className = "", max = 95, ...rest }) {
  const shown = value === undefined || value === null || value === "" ? "" : Math.round(Number(value) * 1000) / 10;
  return (
    <input
      {...rest}
      type="number"
      step="0.5"
      min="0"
      max={max}
      inputMode="decimal"
      value={shown}
      onChange={(e) => { const v = e.target.value; if (v === "") return onChange(undefined); const n = Number(v); onChange(Number.isFinite(n) ? Math.max(0, Math.min(max, n)) / 100 : undefined); }}
      placeholder={placeholder}
      className={`bg-amber-50 border border-amber-200 rounded px-1.5 py-1 text-right font-mono text-[13px] tabular-nums
                  focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-400 ${className}`}
    />
  );
}

export function NumInput({ value, onChange, placeholder = "—", className = "", step = "0.01", ...rest }) {
  return (
    <input
      {...rest}
      type="number"
      step={step}
      value={value === undefined || value === null || value === "" ? "" : value}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      placeholder={placeholder}
      className={`w-full bg-amber-50 border border-amber-200 rounded px-2 py-1 text-right font-mono text-[13px] tabular-nums
                  focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-400 ${className}`}
    />
  );
}

/** A NumInput that COMMITS on blur / Enter instead of on every keystroke —
 * for a figure whose write goes further than this project (a Rates Library
 * price typed on a card: one write, one logged change, not one per digit).
 * The typed draft stays on screen until the committed value comes back. */
export function CommitNumInput({ value, onCommit, ...rest }) {
  const [draft, setDraft] = useState(null);
  useEffect(() => { setDraft(null); }, [value]);
  const commit = () => {
    if (draft === null) return;
    if (draft === undefined || !Number.isFinite(Number(draft)) || Number(draft) === Number(value)) { setDraft(null); return; }
    onCommit(Number(draft));
  };
  return (
    <NumInput
      {...rest}
      value={draft === null ? value : draft}
      onChange={(v) => setDraft(v)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setDraft(null); }}
    />
  );
}

/** Shown by the summary pages when some project rows could not be read from
 * the cloud. Nothing is changed by a failed load: the last-known copy stays
 * on screen where one exists, and Retry re-reads only what is stale. */
/** The ✕ on a clearable notice (lib/notices.js): hides the band until its content changes; "show again" restores it. */
export function ClearNoticeButton({ onClick, className = "" }) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={`flex-none -mr-1 -mt-0.5 w-6 h-6 rounded-md inline-flex items-center justify-center text-current opacity-55 hover:opacity-100 hover:bg-black/10 transition-colors ${className}`}
      title="Clear this notice — it stays cleared until what it says changes; cleared notices can be shown again from the line below"
      aria-label="Clear this notice"
      data-testid="notice-clear"
    >
      <X size={14} />
    </button>
  );
}

export function SummaryLoadNotice({ failedCount, onRetry }) {
  if (!failedCount) return null;
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm px-3 py-2 flex items-center gap-3 flex-wrap" role="alert" data-summary-load-notice>
      <AlertTriangle size={14} className="shrink-0" />
      <span>
        {failedCount === 1 ? "1 project" : `${failedCount} projects`} could not be loaded from the cloud — showing the last saved copy where one exists. Nothing has been changed.
      </span>
      <button type="button" onClick={onRetry} className="ml-auto px-2.5 py-1 rounded border border-amber-400 bg-white hover:bg-amber-100 text-xs font-medium">
        Retry
      </button>
    </div>
  );
}

/** "Sort by" select + direction button shared by Project Management and the Vault (the Dashboard has its own, beside its column headings):
 * `sort` is `{key, dir}`; `options` the list to offer. */
export function ProjectSortBar({ sort, setSort, options, label = "Sort by:" }) {
  const dirFor = (key) => (options.find((o) => o.key === key) || {}).dir || defaultSortDir(key);
  return (
    <div className="flex items-center gap-1.5 text-xs text-neutral-500">
      <span>{label}</span>
      <select
        value={sort.key}
        onChange={(e) => setSort({ key: e.target.value, dir: dirFor(e.target.value) })}
        className="border border-neutral-200 rounded px-2 py-1 text-xs bg-white"
        aria-label="Sort projects by"
      >
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
      <button
        type="button"
        onClick={() => setSort((s) => ({ ...s, dir: s.dir === "asc" ? "desc" : "asc" }))}
        className="inline-flex items-center gap-1 border border-neutral-200 rounded px-2 py-1 text-xs bg-white hover:bg-neutral-50"
        title={sort.dir === "asc" ? "Ascending — click for descending" : "Descending — click for ascending"}
        aria-label="Sort direction"
      >
        {sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
        {sort.dir === "asc" ? "Asc" : "Desc"}
      </button>
    </div>
  );
}
