// Discord webhooks for moderators.
import { WEBHOOK_FREQUENCY, WEBHOOK_URL_HELP, WEBHOOK_URL_UPDATE } from "astro:env/server";
import { queryOne } from "./db";
const s = (n: number) => (n === 1 ? "" : "s");

/** Notify mods of the pending queue every WEBHOOK_FREQUENCY reviews. Fire-and-forget. */
export function sendUpdatesWebhook(siteOrigin: string): void {
  const url = WEBHOOK_URL_UPDATE;
  if (!url) return;
  (async () => {
    const counts = await queryOne<{ reviews: number; professors: number }>(
      `SELECT (SELECT COUNT(*) FROM home_review WHERE status = 'pending') AS reviews,
              (SELECT COUNT(*) FROM home_professor WHERE status = 'pending') AS professors`,
    );
    const { reviews = 0, professors = 0 } = counts ?? {};
    if (reviews % WEBHOOK_FREQUENCY !== 0) return;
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
  const url = WEBHOOK_URL_HELP;
  if (!url) return;
  await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
}
