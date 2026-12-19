import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { performGeoCheck } from "@/lib/seo/geo-check";
import { CREDIT_COSTS } from "@/lib/ai/usage";

type Db = SupabaseClient<Database>;

export type AutomationSettings = Database["public"]["Tables"]["automation_settings"]["Row"];
export type AutomationRun = Database["public"]["Tables"]["automation_runs"]["Row"];

export type AutomationResults = {
  autoVerify?: { verified: number; failed: number; skipped: number };
  geoChecks?: { checked: number; mentioned: number; skipped: number };
  staleAlerts?: { alerts: string[] };
  errors: string[];
};

const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Runs the enabled automations for one organization and logs the outcome to
 * automation_runs. Shared by the daily Vercel cron (service-role client +
 * admin debit) and the "Run now" button (user client + RPC debit), so both
 * paths behave identically.
 */
export async function runAutomationsForOrg({
  db,
  settings,
  trigger,
  openAiKey,
  debit,
}: {
  db: Db;
  settings: AutomationSettings;
  trigger: "CRON" | "MANUAL";
  /** The org's own OpenAI key, or null for platform-managed (wallet-debited) usage. */
  openAiKey: string | null;
  debit: (amount: number, description: string) => Promise<{ error?: string }>;
}): Promise<AutomationResults> {
  const orgId = settings.organization_id;
  const results: AutomationResults = { errors: [] };

  // 1. Auto-verify: re-fetch each deployed change's live page and confirm the
  //    proposed value is actually being served (same engine as the manual
  //    "Verify on live site" button).
  if (settings.auto_verify) {
    const { data: changes } = await db
      .from("site_changes")
      .select("id, page_url, proposed_value")
      .eq("organization_id", orgId)
      .in("status", ["DEPLOYED", "VERIFY_FAILED"])
      .limit(50);

    let verified = 0;
    let failed = 0;
    let skipped = 0;
    const htmlCache = new Map<string, string | null>();

    for (const change of changes ?? []) {
      if (!change.page_url) {
        skipped++;
        continue;
      }
      if (!htmlCache.has(change.page_url)) {
        try {
          const res = await fetch(change.page_url, {
            headers: { "User-Agent": "Mozilla/5.0 (compatible; AIDigiMarket-Verify/1.0)" },
            cache: "no-store",
          });
          htmlCache.set(change.page_url, res.ok ? await res.text() : null);
        } catch {
          htmlCache.set(change.page_url, null);
        }
      }
      const html = htmlCache.get(change.page_url);
      const found = !!html && normalize(html).includes(normalize(change.proposed_value));
      await db
        .from("site_changes")
        .update({ status: found ? "VERIFIED" : "VERIFY_FAILED" })
        .eq("id", change.id);
      if (found) verified++;
      else failed++;
    }
    results.autoVerify = { verified, failed, skipped };
  }

  // 2. Scheduled GEO checks: run every tracked prompt once, debiting credits
  //    per check on platform-managed usage.
  if (settings.geo_checks) {
    const apiKey = openAiKey || process.env.OPENAI_API_KEY || null;
    if (!apiKey) {
      results.errors.push("GEO checks skipped: no OpenAI key configured.");
    } else {
      const { data: prompts } = await db
        .from("geo_tracked_prompts")
        .select("id, prompt, brand_name, competitors")
        .eq("organization_id", orgId)
        .limit(20);

      let checked = 0;
      let mentionedCount = 0;
      let skipped = 0;

      for (const p of prompts ?? []) {
        if (!openAiKey) {
          const { error } = await debit(CREDIT_COSTS.GEO_CHECK, `Automation: GEO check (${p.brand_name})`);
          if (error) {
            skipped += 1;
            if (!results.errors.includes(error)) results.errors.push(error);
            if (error.toLowerCase().includes("insufficient")) {
              skipped += Math.max(0, (prompts?.length ?? 0) - checked - skipped);
              break;
            }
            continue;
          }
        }
        try {
          const outcome = await performGeoCheck({
            prompt: p.prompt,
            brandName: p.brand_name,
            competitors: p.competitors,
            apiKey,
          });
          await db.from("geo_check_results").insert({
            tracked_prompt_id: p.id,
            organization_id: orgId,
            provider: "openai",
            mentioned: outcome.mentioned,
            response_snippet: outcome.responseSnippet,
            competitor_mentions:
              outcome.competitorMentions.length > 0
                ? (outcome.competitorMentions as unknown as Json)
                : null,
          });
          checked++;
          if (outcome.mentioned) mentionedCount++;
        } catch (err) {
          skipped++;
          results.errors.push(err instanceof Error ? err.message : "GEO check failed");
        }
      }
      results.geoChecks = { checked, mentioned: mentionedCount, skipped };
    }
  }

  // 3. Stale-content alerts: flag when the SEO picture is going out of date.
  if (settings.stale_alerts) {
    const alerts: string[] = [];
    const days = Math.max(1, settings.stale_days);

    const { data: latestScans } = await db
      .from("ai_scans")
      .select("created_at, site_url")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(1);
    const latestScan = latestScans?.[0] ?? null;
    if (!latestScan) {
      alerts.push("No AI Scan has been run yet — run one to establish an SEO baseline.");
    } else {
      const ageDays = Math.floor((Date.now() - new Date(latestScan.created_at).getTime()) / DAY_MS);
      if (ageDays >= days) {
        alerts.push(
          `Latest AI Scan of ${latestScan.site_url} is ${ageDays} days old (threshold: ${days}) — re-scan to refresh suggestions.`
        );
      }
    }

    const cutoff = new Date(Date.now() - 7 * DAY_MS).toISOString();
    const { count: unverified } = await db
      .from("site_changes")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status", "DEPLOYED")
      .lt("created_at", cutoff);
    if (unverified && unverified > 0) {
      alerts.push(
        `${unverified} deployed change${unverified > 1 ? "s have" : " has"} been awaiting live verification for over 7 days.`
      );
    }

    results.staleAlerts = { alerts };
  }

  await db.from("automation_runs").insert({
    organization_id: orgId,
    trigger,
    results: results as unknown as Json,
  });

  return results;
}
