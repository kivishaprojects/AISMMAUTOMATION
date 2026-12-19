"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Play, Clock, CheckCircle2, AlertTriangle, History } from "lucide-react";
import {
  saveAutomationSettingsAction,
  runAutomationsNowAction,
} from "./automation-actions";
import type { AutomationRun, AutomationSettings, AutomationResults } from "@/lib/automation/runner";

function summarizeResults(results: AutomationResults): string[] {
  const lines: string[] = [];
  if (results.autoVerify) {
    const { verified, failed, skipped } = results.autoVerify;
    lines.push(
      verified + failed + skipped === 0
        ? "Auto-verify: no deployed changes awaiting verification."
        : `Auto-verify: ${verified} verified, ${failed} not found on the live page${skipped ? `, ${skipped} skipped` : ""}.`
    );
  }
  if (results.geoChecks) {
    const { checked, mentioned, skipped } = results.geoChecks;
    lines.push(
      checked + skipped === 0
        ? "GEO checks: no tracked prompts yet."
        : `GEO checks: ${checked} prompts checked, brand mentioned in ${mentioned}${skipped ? `, ${skipped} skipped` : ""}.`
    );
  }
  if (results.staleAlerts) {
    lines.push(
      results.staleAlerts.alerts.length === 0
        ? "Stale-content alerts: nothing stale — all fresh."
        : `Alerts: ${results.staleAlerts.alerts.join(" ")}`
    );
  }
  for (const e of results.errors) lines.push(`⚠ ${e}`);
  return lines;
}

function Toggle({
  name,
  label,
  description,
  defaultChecked,
}: {
  name: string;
  label: string;
  description: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-neutral-200 p-4 transition hover:border-brand-300">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 h-4 w-4 rounded border-neutral-300 accent-brand-600"
      />
      <span>
        <span className="block text-sm font-semibold text-neutral-900">{label}</span>
        <span className="mt-0.5 block text-xs text-neutral-500">{description}</span>
      </span>
    </label>
  );
}

export function AutomationWorkflows({
  organizationId,
  settings,
  runs,
}: {
  organizationId: string;
  settings: AutomationSettings | null;
  runs: AutomationRun[];
}) {
  const router = useRouter();
  const [saveState, saveAction, isSaving] = useActionState(
    (prev: unknown, formData: FormData) =>
      saveAutomationSettingsAction(organizationId, prev, formData),
    null
  );
  const [isRunning, startRun] = useTransition();
  const [runError, setRunError] = useState<string | null>(null);
  const [runResults, setRunResults] = useState<AutomationResults | null>(null);

  return (
    <div className="space-y-6">
      <form action={saveAction} className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-neutral-900">Workflows</h2>
        <p className="mt-0.5 text-xs text-neutral-500">
          Enabled workflows run automatically every day at 03:00 UTC, and whenever you press Run now.
        </p>

        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <Toggle
            name="auto_verify"
            label="Auto-verify deployed changes"
            description="Re-fetches each deployed change's live page daily and marks it Verified or Verify failed — closing the Audit → Execute → Verify loop without you clicking anything."
            defaultChecked={settings?.auto_verify ?? false}
          />
          <Toggle
            name="geo_checks"
            label="Scheduled GEO checks"
            description="Runs every tracked prompt from Rank & AI Visibility daily, building a mention-rate history over time. Costs 2 credits per prompt on platform-managed usage."
            defaultChecked={settings?.geo_checks ?? false}
          />
          <Toggle
            name="stale_alerts"
            label="Stale-content alerts"
            description="Flags when your latest AI Scan is older than the threshold below, and when deployed changes have sat unverified for over a week."
            defaultChecked={settings?.stale_alerts ?? false}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs text-neutral-600">
            Scan staleness threshold:
            <input
              type="number"
              name="stale_days"
              min={1}
              max={365}
              defaultValue={settings?.stale_days ?? 30}
              className="w-20 rounded-lg border border-neutral-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none"
            />
            days
          </label>
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {isSaving ? "Saving…" : "Save settings"}
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => {
              setRunError(null);
              setRunResults(null);
              startRun(async () => {
                const result = await runAutomationsNowAction(organizationId);
                if (result.error) setRunError(result.error);
                else if (result.results) {
                  setRunResults(result.results);
                  router.refresh();
                }
              });
            }}
            className="flex items-center gap-1.5 rounded-lg border border-brand-600 px-4 py-2 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-50"
          >
            <Play size={12} />
            {isRunning ? "Running…" : "Run now"}
          </button>
          {saveState && "success" in saveState && saveState.success && (
            <span className="flex items-center gap-1 text-xs text-emerald-600">
              <CheckCircle2 size={13} /> Saved
            </span>
          )}
        </div>
        {saveState && "error" in saveState && saveState.error && (
          <p className="mt-2 text-xs text-red-600">{saveState.error}</p>
        )}
        {runError && <p className="mt-2 text-xs text-red-600">{runError}</p>}

        {runResults && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <p className="text-xs font-semibold text-emerald-800">Run complete:</p>
            <ul className="mt-1 space-y-0.5 text-xs text-emerald-900">
              {summarizeResults(runResults).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </form>

      <div className="rounded-2xl border border-neutral-200 bg-white p-5">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
          <History size={13} /> Run history
        </p>
        {runs.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500">
            No runs yet. Enable a workflow above and press Run now — or wait for tonight&apos;s
            scheduled run.
          </p>
        ) : (
          <div className="mt-2 divide-y divide-neutral-100">
            {runs.map((run) => {
              const results = run.results as unknown as AutomationResults;
              const lines = summarizeResults(results ?? { errors: [] });
              const hasAlert =
                (results?.staleAlerts?.alerts?.length ?? 0) > 0 || (results?.errors?.length ?? 0) > 0;
              return (
                <div key={run.id} className="flex items-start gap-3 py-3">
                  <span
                    className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      run.trigger === "CRON"
                        ? "bg-brand-50 text-brand-700"
                        : "bg-neutral-100 text-neutral-600"
                    }`}
                  >
                    {run.trigger === "CRON" ? "Scheduled" : "Manual"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-xs text-neutral-500">
                      <Clock size={11} /> {new Date(run.created_at).toLocaleString()}
                      {hasAlert && <AlertTriangle size={11} className="text-amber-500" />}
                    </p>
                    <ul className="mt-1 space-y-0.5 text-xs text-neutral-700">
                      {lines.length === 0 ? <li>Nothing to do.</li> : lines.map((l, i) => <li key={i}>{l}</li>)}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
