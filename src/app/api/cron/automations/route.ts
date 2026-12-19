import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { debitWalletCreditsAdmin } from "@/lib/ai/usage";
import { runAutomationsForOrg } from "@/lib/automation/runner";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Daily automation cron (see vercel.json). Vercel sends
 * `Authorization: Bearer ${CRON_SECRET}` with each invocation; anything
 * without it is rejected.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: settingsRows, error } = await admin
    .from("automation_settings")
    .select("*")
    .or("auto_verify.eq.true,geo_checks.eq.true,stale_alerts.eq.true")
    .limit(100);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const summary: Array<{ organization_id: string; ok: boolean; error?: string }> = [];

  for (const settings of settingsRows ?? []) {
    const orgId = settings.organization_id;
    const { data: integration } = await admin
      .from("org_integrations")
      .select("mode, api_key")
      .eq("organization_id", orgId)
      .eq("provider", "openai")
      .maybeSingle();
    const openAiKey =
      integration?.mode === "CUSTOM" && integration.api_key ? integration.api_key : null;

    try {
      await runAutomationsForOrg({
        db: admin,
        settings,
        trigger: "CRON",
        openAiKey,
        debit: (amount, description) => debitWalletCreditsAdmin(orgId, amount, description),
      });
      summary.push({ organization_id: orgId, ok: true });
    } catch (err) {
      summary.push({
        organization_id: orgId,
        ok: false,
        error: err instanceof Error ? err.message : "run failed",
      });
    }
  }

  return NextResponse.json({ ran: summary.length, summary });
}
