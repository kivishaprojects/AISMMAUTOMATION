"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { resolveOpenAiKey, debitWalletCredits, refundWalletCredits, CREDIT_COSTS } from "@/lib/ai/usage";
import { performGeoCheck } from "@/lib/seo/geo-check";

const addPromptSchema = z.object({
  prompt: z.string().min(5, "Enter the prompt to track"),
  brandName: z.string().min(1, "Enter the brand/client name to look for"),
  competitors: z.string().optional(),
});

export async function addTrackedPromptAction(
  organizationId: string,
  _prevState: unknown,
  formData: FormData
) {
  const parsed = addPromptSchema.safeParse({
    prompt: formData.get("prompt"),
    brandName: formData.get("brandName"),
    competitors: formData.get("competitors") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase.from("geo_tracked_prompts").insert({
    organization_id: organizationId,
    created_by: user.id,
    prompt: parsed.data.prompt,
    brand_name: parsed.data.brandName,
    competitors: parsed.data.competitors?.trim() || null,
  });

  if (error) return { error: error.message };

  revalidatePath("/dashboard/analytics/geo-tracking");
  return { success: true };
}

export async function deleteTrackedPromptAction(promptId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("geo_tracked_prompts").delete().eq("id", promptId);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/analytics/geo-tracking");
}

export async function runGeoCheckAction(organizationId: string, promptId: string) {
  const supabase = await createClient();

  const { data: tracked } = await supabase
    .from("geo_tracked_prompts")
    .select("prompt, brand_name, competitors")
    .eq("id", promptId)
    .single();
  if (!tracked) throw new Error("Tracked prompt not found");

  const apiKeyOverride = await resolveOpenAiKey(supabase, organizationId);
  if (!apiKeyOverride) {
    const { error: debitError } = await debitWalletCredits(
      supabase,
      organizationId,
      CREDIT_COSTS.GEO_CHECK,
      "GEO visibility check"
    );
    if (debitError) throw new Error(debitError);
  }

  const apiKey = apiKeyOverride || process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("No OpenAI key available.");

  try {
    const outcome = await performGeoCheck({
      prompt: tracked.prompt,
      brandName: tracked.brand_name,
      competitors: tracked.competitors,
      apiKey,
    });

    const { error: insertError } = await supabase.from("geo_check_results").insert({
      tracked_prompt_id: promptId,
      organization_id: organizationId,
      provider: "openai",
      mentioned: outcome.mentioned,
      response_snippet: outcome.responseSnippet,
      competitor_mentions: outcome.competitorMentions.length > 0 ? outcome.competitorMentions : null,
    });
    if (insertError) throw new Error(insertError.message);

    revalidatePath("/dashboard/analytics/geo-tracking");
    return { mentioned: outcome.mentioned };
  } catch (err) {
    if (!apiKeyOverride) {
      await refundWalletCredits(organizationId, CREDIT_COSTS.GEO_CHECK, "Refund: failed GEO check");
    }
    throw err;
  }
}
