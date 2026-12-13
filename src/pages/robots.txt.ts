// GET /robots.txt
import type { APIRoute } from "astro";

const ROBOTS = "User-agent: *\nAllow: /\n\nSitemap: https://planetterp.com/sitemap.xml";

export const GET: APIRoute = () => new Response(ROBOTS, { headers: { "Content-Type": "text/plain" } });
