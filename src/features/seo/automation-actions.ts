"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { resolveOpenAiKey, debitWalletCredits } from "@/lib/ai/usage";
import { runAutomationsForOrg, type AutomationResults } from "@/lib/automation/runner";

const settingsSchema = z.object({
  autoVerify: z.boolean(),
  geoChecks: z.boolean(),
  staleAlerts: z.boolean(),
  staleDays: z.coerce.number().int().min(1).max(365),
});

export async function saveAutomationSettingsAction(
  organizationId: string,
  _prevState: unknown,
  formData: FormData
) {
  const parsed = settingsSchema.safeParse({
    autoVerify: formData.get("auto_verify") === "on",
    geoChecks: formData.get("geo_checks") === "on",
    staleAlerts: formData.get("stale_alerts") === "on",
    staleDays: formData.get("stale_days") || 30,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase.from("automation_settings").upsert(
    {
      organization_id: organizationId,
      auto_verify: parsed.data.autoVerify,
      geo_checks: parsed.data.geoChecks,
      stale_alerts: parsed.data.staleAlerts,
      stale_days: parsed.data.staleDays,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "organization_id" }
  );
  if (error) return { error: error.message };

  revalidatePath("/dashboard/seo/automation");
  return { success: true };
}

export async function runAutomationsNowAction(
  organizationId: string
): Promise<{ error?: string; results?: AutomationResults }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const { data: settings } = await supabase
    .from("automation_settings")
    .select("*")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!settings) return { error: "Save your automation settings first." };
  if (!settings.auto_verify && !settings.geo_checks && !settings.stale_alerts) {
    return { error: "Enable at least one automation, save, then run." };
  }

  const openAiKey = await resolveOpenAiKey(supabase, organizationId);

  try {
    const results = await runAutomationsForOrg({
      db: supabase,
      settings,
      trigger: "MANUAL",
      openAiKey,
      debit: (amount, description) => debitWalletCredits(supabase, organizationId, amount, description),
    });
    revalidatePath("/dashboard/seo/automation");
    return { results };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Automation run failed" };
  }
}
