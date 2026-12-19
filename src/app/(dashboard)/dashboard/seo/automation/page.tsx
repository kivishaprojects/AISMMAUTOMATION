import { getCurrentUserOrgs } from "@/features/org/queries";
import { createClient } from "@/lib/supabase/server";
import { AutomationWorkflows } from "@/features/seo/AutomationWorkflows";

export const maxDuration = 120;

export default async function SeoAutomationPage() {
  const orgs = await getCurrentUserOrgs();
  const org = orgs[0];
  if (!org) return <p className="text-sm text-neutral-500">You&apos;re not part of an organization yet.</p>;

  const supabase = await createClient();
  const [{ data: settings }, { data: runs }] = await Promise.all([
    supabase.from("automation_settings").select("*").eq("organization_id", org.id).maybeSingle(),
    supabase
      .from("automation_runs")
      .select("*")
      .eq("organization_id", org.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">Automation Workflows</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Set-and-forget monitoring: daily auto-verification of deployed changes, scheduled GEO
          visibility checks, and stale-content alerts. Runs every day at 03:00 UTC.
        </p>
      </div>
      <AutomationWorkflows organizationId={org.id} settings={settings ?? null} runs={runs ?? []} />
    </div>
  );
}
