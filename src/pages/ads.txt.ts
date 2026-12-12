// GET /ads.txt
import type { APIRoute } from "astro";

const ADS = "google.com, pub-8981508768288124, DIRECT, f08c47fec0942fa0";

export const GET: APIRoute = () => new Response(ADS, { headers: { "Content-Type": "text/plain" } });
