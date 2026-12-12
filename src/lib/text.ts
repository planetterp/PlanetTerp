import { query } from "./db";

export const COURSE_CODE_REGEX = /[A-Za-z]{4}[0-9]{3,6}/g;

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" })[c]!);
}

/**
 * Escape `text` and link every course code in it that names a recent course
 * (Review#get_content_with_course_links and the course description linker).
 * Pass `escape: false` for trusted HTML (course descriptions are rendered unescaped).
 */
export async function linkCourses(text: string, { escape = true } = {}): Promise<string> {
  let html = escape ? escapeHtml(text) : text;
  const codes = [...new Set(html.match(COURSE_CODE_REGEX) ?? [])];
  if (!codes.length) return html;
  const rows = await query<{ name: string }>(
    "SELECT name FROM home_course WHERE is_recent = 1 AND name IN (?)",
    [codes],
  );
  for (const { name } of rows) {
    html = html.replaceAll(name, `<a href="/course/${name}">${name}</a>`);
  }
  return html;
}

export const pluralize = (n: number, singular: string, plural = `${singular}s`) => (n === 1 ? singular : plural);
