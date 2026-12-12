import { query } from "./db";

export type SearchResult =
  | { type: "professor"; id: number; name: string; slug: string; url: string }
  | { type: "course"; id: number; name: string; title: string | null; url: string };

export const professorUrl = (slug: string) => `/professor/${slug}`;
export const courseUrl = (name: string) => `/course/${name}`;

/** Verified professors (by name) then recent courses (by name or title), alphabetical. */
export async function search(
  term: string,
  limit: number,
  { professors = false, courses = false, offset = 0 } = {},
): Promise<SearchResult[]> {
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const [profRows, courseRows] = await Promise.all([
    professors
      ? query<{ id: number; name: string; slug: string }>(
          "SELECT id, name, slug FROM home_professor WHERE status = 'verified' AND name LIKE ? ORDER BY name LIMIT ?",
          [like, offset + limit],
        )
      : [],
    courses
      ? query<{ id: number; name: string; title: string | null }>(
          "SELECT id, name, title FROM home_course WHERE is_recent = 1 AND (name LIKE ? OR title LIKE ?) ORDER BY name LIMIT ?",
          [like, like, offset + limit],
        )
      : [],
  ]);
  const results: SearchResult[] = [
    ...profRows.map((p) => ({ type: "professor" as const, ...p, url: professorUrl(p.slug) })),
    ...courseRows.map((c) => ({ type: "course" as const, ...c, url: courseUrl(c.name) })),
  ];
  return results.slice(offset, offset + limit);
}
