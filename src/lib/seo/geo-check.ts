import "server-only";

export type GeoCheckOutcome = {
  mentioned: boolean;
  responseSnippet: string;
  competitorMentions: { name: string; mentioned: boolean }[];
};

/**
 * Core GEO visibility check: asks the model the tracked prompt and reports
 * whether the brand (and each tracked competitor) is mentioned in the answer.
 * Shared by the GEO tracking tool (manual runs) and Automation Workflows
 * (scheduled runs).
 */
export async function performGeoCheck({
  prompt,
  brandName,
  competitors,
  apiKey,
}: {
  prompt: string;
  brandName: string;
  competitors: string | null;
  apiKey: string;
}): Promise<GeoCheckOutcome> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
    }),
  });
  if (!res.ok) throw new Error(`GEO check failed: ${await res.text()}`);
  const json = await res.json();
  const responseText: string = json.choices?.[0]?.message?.content ?? "";

  const lowerResponse = responseText.toLowerCase();
  const mentioned = lowerResponse.includes(brandName.toLowerCase());

  const competitorNames = (competitors ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  const competitorMentions = competitorNames.map((name) => ({
    name,
    mentioned: lowerResponse.includes(name.toLowerCase()),
  }));

  return { mentioned, responseSnippet: responseText.slice(0, 600), competitorMentions };
}
