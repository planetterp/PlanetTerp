// GET /api/v1/search
import { apiView } from "@/lib/api/response";
import { param, paramInt } from "@/lib/api/params";
import { search } from "@/lib/search";

export const { GET, HEAD, OPTIONS, ALL } = apiView("Search", async ({ searchParams }) => {
  const query = param(searchParams, "query");
  const limit = paramInt(searchParams, "limit", { default: 30, min: 0, max: 100 });
  const offset = paramInt(searchParams, "offset", { default: 0, min: 0 });
  // `limit` is the end index, not the page size (as the previous API did)
  const results = await search(query, Math.max(0, limit - offset), { offset, professors: true, courses: true });
  return results.map((r) => ({
    type: r.type,
    name: r.name,
    slug: r.type === "course" ? r.name : r.slug,
  }));
});
