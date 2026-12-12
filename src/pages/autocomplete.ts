import type { APIRoute } from "astro";
import { search } from "@/lib/search";

export const GET: APIRoute = async ({ url, locals }) => {
  const term = url.searchParams.get("query");
  if (term === null) return new Response("Not found", { status: 404 });
  const types = url.searchParams.getAll("types[]");
  const attrs = url.searchParams.getAll("return_attrs[]");
  const results = await search(term, 10, { professors: types.includes("professor"), courses: types.includes("course") });

  return Response.json(
    results.map((r) => {
      const result: Record<string, unknown> = {};
      if (attrs.includes("url")) result.url = r.url;
      if (attrs.includes("pk")) result.pk = r.id;
      if (attrs.includes("name")) result.name = r.name;
      // mods see ids to tell same-named professors apart (Professor.__str__)
      const label = locals.user?.isMod && r.type === "professor" ? `${r.name} (${r.id})` : r.name;
      return { label, result };
    }),
  );
};
