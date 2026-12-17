// GET /sitemap.xml. Every sitemap is paginated at 50,000 URLs and
// `?p=N` selects page N of each; a page that is empty for any sitemap is a 404.
import { SITE_URL } from "astro:env/server";
import type { APIRoute } from "astro";
import { query, queryOne } from "@/lib/db";
import { pyInt } from "@/lib/api/params";

const PAGE_SIZE = 50_000;

type Entry = { location: string; changefreq: string; priority: string };
type SitemapDef = { changefreq: string; priority: string; count: () => Promise<number>; page: (offset: number) => Promise<string[]> };

const staticSitemap = (changefreq: string, priority: string, paths: string[]): SitemapDef => ({
  changefreq,
  priority,
  count: async () => paths.length,
  page: async (offset) => paths.slice(offset, offset + PAGE_SIZE),
});

const SITEMAPS: SitemapDef[] = [
  {
    changefreq: "weekly",
    priority: "0.5",
    count: async () => (await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM home_course"))!.n,
    page: async (offset) =>
      (await query<{ name: string }>("SELECT name FROM home_course ORDER BY id LIMIT ? OFFSET ?", [PAGE_SIZE, offset]))
        .map((c) => `/course/${encodePath(c.name)}`),
  },
  {
    changefreq: "daily",
    priority: "0.5",
    count: async () => (await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM home_professor WHERE status = 'verified'"))!.n,
    page: async (offset) =>
      (await query<{ slug: string }>(
        "SELECT slug FROM home_professor WHERE status = 'verified' ORDER BY id LIMIT ? OFFSET ?",
        [PAGE_SIZE, offset],
      )).map((p) => `/professor/${encodePath(String(p.slug))}`),
  },
  staticSitemap("daily", "1", ["/"]),
  staticSitemap("weekly", "0.5", [
    "/login", "/grades", "/tools", "/tools/demographics", "/tools/popularcourses",
    "/tools/coursedifficulty", "/tools/geneds", "/tools/gradeinflation",
    "/api",
  ]),
  staticSitemap("weekly", "0.2", ["/about"]),
];

/** URL path quoting: RFC 3986 unreserved chars plus sub-delims and "/~:@" stay as-is. */
function encodePath(s: string): string {
  return encodeURIComponent(s).replace(/%(21|24|26|27|28|29|2A|2B|2C|3B|3D|3A|40|2F|7E)/gi, (m) =>
    decodeURIComponent(m),
  );
}

/** HTML escape. */
const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

export const GET: APIRoute = async ({ url, rewrite }) => {
  const notFound = () => rewrite("/404");
  // page must be an integer >= 1 and <= num_pages (page 1 is always allowed)
  const p = url.searchParams.getAll("p");
  const page = p.length ? pyInt(p[p.length - 1]) : 1;
  if (page === null || page < 1) return notFound();

  // e.g. https://planetterp.com
  const site = SITE_URL;
  if (!site) throw new Error("SITE_URL is not set");

  const entries: Entry[] = [];
  for (const sm of SITEMAPS) {
    const numPages = Math.max(1, Math.ceil((await sm.count()) / PAGE_SIZE));
    if (page > numPages) return notFound();
    for (const path of await sm.page((page - 1) * PAGE_SIZE)) {
      entries.push({ location: new URL(path, site).href, changefreq: sm.changefreq, priority: sm.priority });
    }
  }

  const urls = entries
    .map((e) => `<url><loc>${escape(e.location)}</loc><changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority></url>`)
    .join("");
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    `${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml", "X-Robots-Tag": "noindex, noodp, noarchive" },
  });
};
