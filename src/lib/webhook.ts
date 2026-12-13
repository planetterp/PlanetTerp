// Discord webhooks for moderators.
import { queryOne } from "./db";

const env = (k: string) => process.env[k] ?? import.meta.env?.[k] ?? "";
const s = (n: number) => (n === 1 ? "" : "s");

/** Notify mods of the pending queue every WEBHOOK_FREQUENCY reviews. Fire-and-forget. */
export function sendUpdatesWebhook(siteOrigin: string): void {
  const url = env("WEBHOOK_URL_UPDATE");
  if (!url) return;
  (async () => {
    const counts = await queryOne<{ reviews: number; professors: number }>(
      `SELECT (SELECT COUNT(*) FROM home_review WHERE status = 'pending') AS reviews,
              (SELECT COUNT(*) FROM home_professor WHERE status = 'pending') AS professors`,
    );
    const { reviews = 0, professors = 0 } = counts ?? {};
    if (reviews % Number(env("WEBHOOK_FREQUENCY") || 20) !== 0) return;
    let title = `${reviews} unverified review${s(reviews)}`;
    if (professors) title += ` and ${professors} unverified professor${s(professors)}`;
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ embeds: [{ title, description: "\n", url: `${siteOrigin}/admin` }] }),
    });
  })().catch((e) => console.error("updates webhook failed", e));
}

/** Post a plain message to WEBHOOK_URL_HELP (review "help" action). */
export async function sendHelpWebhook(payload: unknown): Promise<void> {
  const url = env("WEBHOOK_URL_HELP");
  if (!url) return;
  await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
}
