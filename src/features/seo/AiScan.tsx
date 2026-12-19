"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles, Play, CheckCircle2, Wrench, History, ThumbsUp, X, RotateCcw } from "lucide-react";
import { runAiScanAction, executeSuggestionAction, setSuggestionStatusAction } from "./ai-scan-actions";
import { ChangesQueue } from "./ChangesQueue";
import type { SiteChange } from "./site-changes-queries";
import type { AiScan } from "./ai-scan-queries";
import type { ScanScores, ScanSuggestion, SuggestionStatus } from "@/lib/ai/ai-scan";

const STATUS_CHIPS: Record<SuggestionStatus, { label: string; className: string }> = {
  DETECTED: { label: "Detected", className: "bg-neutral-100 text-neutral-600" },
  APPROVED: { label: "Approved", className: "bg-blue-100 text-blue-700" },
  DISMISSED: { label: "Dismissed", className: "bg-neutral-200 text-neutral-500" },
  COMPLETED: { label: "Completed", className: "bg-emerald-100 text-emerald-700" },
};

export function suggestionStatus(s: ScanSuggestion): SuggestionStatus {
  if (s.executed_batch_id) return "COMPLETED";
  return s.status ?? "DETECTED";
}

const CATEGORY_LABELS: Record<ScanSuggestion["category"], string> = {
  TECHNICAL: "Technical SEO",
  ON_PAGE: "On-Page",
  CONTENT: "Content",
  SCHEMA: "Structured Data",
  GEO: "GEO / AI Search",
  PERFORMANCE: "Performance",
};

const IMPACT_STYLES: Record<ScanSuggestion["impact"], string> = {
  HIGH: "bg-red-100 text-red-700",
  MEDIUM: "bg-amber-100 text-amber-700",
  LOW: "bg-neutral-100 text-neutral-600",
};

function ScoreBar({ label, value }: { label: string; value: number }) {
  const tone = value >= 75 ? "bg-emerald-500" : value >= 50 ? "bg-amber-500" : "bg-red-500";
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-neutral-600">{label}</span>
        <span className="font-semibold text-neutral-900">{value}</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-neutral-100">
        <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function SuggestionCard({
  organizationId,
  scanId,
  suggestion,
  hasRepo,
  batchChanges,
}: {
  organizationId: string;
  scanId: string;
  suggestion: ScanSuggestion;
  hasRepo: boolean;
  batchChanges: SiteChange[] | null;
}) {
  const [isPending, startTransition] = useTransition();
  const [isStatusPending, startStatusTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [changes, setChanges] = useState<SiteChange[] | null>(batchChanges);
  const [open, setOpen] = useState(false);
  const [localStatus, setLocalStatus] = useState<SuggestionStatus>(suggestionStatus(suggestion));
  const status: SuggestionStatus = changes ? "COMPLETED" : localStatus;
  const executed = status === "COMPLETED";
  const dismissed = status === "DISMISSED";
  const executable = suggestion.execute_type !== "MANUAL";

  const setStatus = (next: "DETECTED" | "APPROVED" | "DISMISSED") => {
    setError(null);
    startStatusTransition(async () => {
      const result = await setSuggestionStatusAction(organizationId, scanId, suggestion.id, next);
      if (result.error) setError(result.error);
      else setLocalStatus(next);
    });
  };

  return (
    <div className={`rounded-xl border border-neutral-200 bg-white p-4 ${dismissed ? "opacity-60" : ""}`}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-start justify-between gap-3 text-left">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${IMPACT_STYLES[suggestion.impact]}`}>
              {suggestion.impact}
            </span>
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-medium text-brand-700">
              {CATEGORY_LABELS[suggestion.category] ?? suggestion.category}
            </span>
            <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_CHIPS[status].className}`}>
              {executed && <CheckCircle2 size={10} />} {STATUS_CHIPS[status].label}
            </span>
          </div>
          <p className="mt-1.5 text-sm font-semibold text-neutral-900">{suggestion.title}</p>
          <p className="mt-0.5 line-clamp-2 text-xs text-neutral-500">{suggestion.problem}</p>
        </div>
        <span className="shrink-0 text-xs text-neutral-400">{open ? "Hide" : "Details"}</span>
      </button>

      {open && (
        <div className="mt-3 space-y-2 border-t border-neutral-100 pt-3 text-xs text-neutral-600">
          <p><span className="font-semibold text-neutral-900">Why it matters:</span> {suggestion.why_it_matters}</p>
          <p><span className="font-semibold text-neutral-900">Recommendation:</span> {suggestion.recommendation}</p>
          <p><span className="font-semibold text-neutral-900">Expected outcome:</span> {suggestion.expected_outcome}</p>
          {suggestion.affected_urls.length > 0 && (
            <p className="break-all">
              <span className="font-semibold text-neutral-900">Affected:</span> {suggestion.affected_urls.join(", ")}
            </p>
          )}
          <p>
            <span className="font-semibold text-neutral-900">Difficulty:</span> {suggestion.difficulty}
            {" · "}
            <span className="font-semibold text-neutral-900">Execution:</span>{" "}
            {executable ? "AI can generate this fix" : "Manual implementation"}
          </p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {dismissed ? (
          <button
            onClick={() => setStatus("DETECTED")}
            disabled={isStatusPending}
            className="flex items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50 disabled:opacity-50"
          >
            <RotateCcw size={12} /> Restore
          </button>
        ) : !executed ? (
          <>
            {executable && (
              <button
                onClick={() => {
                  setError(null);
                  startTransition(async () => {
                    const result = await executeSuggestionAction(organizationId, scanId, suggestion.id);
                    if (result.error) setError(result.error);
                    else if (result.changes) {
                      setChanges(result.changes);
                      setLocalStatus("COMPLETED");
                    }
                  });
                }}
                disabled={isPending}
                className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <Play size={12} />
                {isPending ? "Generating fix…" : "Execute"}
              </button>
            )}
            {!executable && (
              <span className="flex items-center gap-1.5 rounded-lg bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-500">
                <Wrench size={12} /> Manual
              </span>
            )}
            {status === "DETECTED" && (
              <button
                onClick={() => setStatus("APPROVED")}
                disabled={isStatusPending}
                className="flex items-center gap-1.5 rounded-lg border border-blue-300 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
              >
                <ThumbsUp size={12} /> Approve
              </button>
            )}
            <button
              onClick={() => setStatus("DISMISSED")}
              disabled={isStatusPending}
              className="flex items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-500 hover:bg-neutral-50 disabled:opacity-50"
            >
              <X size={12} /> Dismiss
            </button>
          </>
        ) : null}
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      {changes && changes.length > 0 && (
        <div className="mt-3 border-t border-neutral-100 pt-3">
          <p className="mb-2 text-xs font-semibold text-neutral-900">
            Proposed changes — review, edit, and deploy as a Pull Request:
          </p>
          <ChangesQueue organizationId={organizationId} changes={changes} hasRepo={hasRepo} />
        </div>
      )}
    </div>
  );
}

function ScanResult({
  organizationId,
  scan,
  hasRepo,
  executedBatches,
}: {
  organizationId: string;
  scan: AiScan;
  hasRepo: boolean;
  executedBatches: Record<string, SiteChange[]>;
}) {
  const scores = scan.scores as unknown as ScanScores;
  const suggestions = (scan.suggestions as unknown as ScanSuggestion[]) ?? [];
  const overallTone =
    scores.overall >= 75 ? "text-emerald-600" : scores.overall >= 50 ? "text-amber-600" : "text-red-600";

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="break-all text-sm font-semibold text-neutral-900">{scan.site_url}</p>
            <p className="text-xs text-neutral-500">
              {scan.pages_crawled} pages scanned · {new Date(scan.created_at).toLocaleString()}
            </p>
          </div>
          <div className="text-right">
            <p className={`text-3xl font-bold ${overallTone}`}>{scores.overall}</p>
            <p className="text-[10px] font-medium uppercase tracking-wide text-neutral-400">SEO Health</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <ScoreBar label="Technical" value={scores.technical} />
          <ScoreBar label="On-Page" value={scores.onPage} />
          <ScoreBar label="Content" value={scores.content} />
          <ScoreBar label="Structured Data" value={scores.structuredData} />
          <ScoreBar label="GEO Readiness" value={scores.geoReadiness} />
        </div>

        {scan.summary && <p className="mt-4 text-sm text-neutral-600">{scan.summary}</p>}
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-neutral-900">
            Review & Suggestions ({suggestions.length})
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {(["DETECTED", "APPROVED", "COMPLETED", "DISMISSED"] as const).map((st) => {
              const count = suggestions.filter((s) => suggestionStatus(s) === st).length;
              if (count === 0) return null;
              return (
                <span key={st} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_CHIPS[st].className}`}>
                  {count} {STATUS_CHIPS[st].label.toLowerCase()}
                </span>
              );
            })}
          </div>
        </div>
        <p className="mt-0.5 text-xs text-neutral-500">
          Ordered by impact. Each suggestion is a task: approve it, execute it (generates the concrete fix
          into the changes queue), or dismiss it — nothing touches your site without you deploying it.
        </p>
        <div className="mt-3 space-y-3">
          {suggestions.map((s) => (
            <SuggestionCard
              key={s.id}
              organizationId={organizationId}
              scanId={scan.id}
              suggestion={s}
              hasRepo={hasRepo}
              batchChanges={s.executed_batch_id ? executedBatches[s.executed_batch_id] ?? null : null}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function ScanHistoryList({ scans, activeScanId }: { scans: AiScan[]; activeScanId: string | null }) {
  if (scans.length === 0) return null;
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
        <History size={13} /> Recent scans
      </p>
      <div className="mt-2 divide-y divide-neutral-100">
        {scans.map((s) => {
          const scores = s.scores as unknown as ScanScores;
          const suggestions = (s.suggestions as unknown as ScanSuggestion[]) ?? [];
          const executedCount = suggestions.filter((x) => x.executed_batch_id).length;
          const isActive = s.id === activeScanId;
          const tone =
            scores.overall >= 75 ? "text-emerald-600" : scores.overall >= 50 ? "text-amber-600" : "text-red-600";
          return (
            <Link
              key={s.id}
              href={`/dashboard/seo/ai-scan?scan=${s.id}`}
              className={`flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition hover:bg-neutral-50 ${
                isActive ? "bg-brand-50/60" : ""
              }`}
            >
              <div className="min-w-0">
                <p className={`truncate text-sm font-medium ${isActive ? "text-brand-700" : "text-neutral-900"}`}>
                  {s.site_url.replace(/^https?:\/\//, "")}
                </p>
                <p className="text-xs text-neutral-500">
                  {new Date(s.created_at).toLocaleString()} · {s.pages_crawled} pages ·{" "}
                  {suggestions.length} suggestions
                  {executedCount > 0 ? ` · ${executedCount} executed` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className={`text-sm font-bold ${tone}`}>{scores.overall}</span>
                <span className="rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600">
                  {isActive ? "Open" : executedCount > 0 ? "Resume" : "View"}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function AiScanTool({
  organizationId,
  hasRepo,
  initialScans,
  executedBatches,
  selectedScanId,
}: {
  organizationId: string;
  hasRepo: boolean;
  initialScans: AiScan[];
  executedBatches: Record<string, SiteChange[]>;
  selectedScanId: string | null;
}) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(
    async (prev: unknown, formData: FormData) => {
      const result = await runAiScanAction(organizationId, prev, formData);
      if (result && "success" in result && result.success && "scanId" in result) {
        router.push(`/dashboard/seo/ai-scan?scan=${result.scanId}`);
        router.refresh();
      }
      return result;
    },
    null
  );

  const activeScan =
    initialScans.find((s) => s.id === selectedScanId) ?? initialScans[0] ?? null;

  return (
    <div className="space-y-6">
      <form action={formAction} className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            name="url"
            placeholder="https://yourwebsite.com"
            required
            className="flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isPending}
            className="flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Sparkles size={14} />
            {isPending ? "Scanning… (up to 2 min)" : "Run AI Scan"}
          </button>
        </div>
        <textarea
          name="businessContext"
          placeholder="Optional context: business name, industry, target market, competitors, target keywords…"
          rows={2}
          className="mt-3 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
        />
        {state && "error" in state && state.error && (
          <p className="mt-2 text-sm text-red-600">{state.error}</p>
        )}
      </form>

      <ScanHistoryList scans={initialScans} activeScanId={activeScan?.id ?? null} />

      {activeScan ? (
        <ScanResult
          organizationId={organizationId}
          scan={activeScan}
          hasRepo={hasRepo}
          executedBatches={executedBatches}
        />
      ) : (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-10 text-center">
          <p className="text-sm text-neutral-500">
            No scans yet. Enter your website above — AI Scan crawls your site (sitemap, robots.txt, and up
            to 8 representative pages), scores its SEO and GEO health, and produces suggestions you can
            execute with one click.
          </p>
        </div>
      )}
    </div>
  );
}
