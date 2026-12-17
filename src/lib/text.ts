import { query } from "./db";
import { escapeHtml } from "./html";

const COURSE_CODE_REGEX = /[A-Za-z]{4}[0-9]{3,6}/g;

/**
 * Link every course code in each of `htmls` that names a recent course, with
 * one query for all of them. The strings are HTML: escape text first.
 */
export async function linkCourseCodes(htmls: string[]): Promise<string[]> {
  const codes = new Set(htmls.flatMap((html) => html.match(COURSE_CODE_REGEX) ?? []));
  if (!codes.size) return htmls;
  const known = new Set(
    (await query<{ name: string }>("SELECT name FROM home_course WHERE is_recent = 1 AND name IN (?)", [[...codes]]))
      .map((r) => r.name),
  );
  return htmls.map((html) => {
    for (const code of new Set(html.match(COURSE_CODE_REGEX) ?? [])) {
      if (known.has(code)) html = html.replaceAll(code, `<a href="/course/${code}">${code}</a>`);
    }
    return html;
  });
}

/**
 * Escape `text` and link the course codes in it. Pass `escape: false` for
 * trusted HTML (course descriptions are rendered unescaped).
 */
export async function linkCourses(text: string, { escape = true } = {}): Promise<string> {
  const [html] = await linkCourseCodes([escape ? escapeHtml(text) : text]);
  return html;
}

export const pluralize = (n: number, singular: string, plural = `${singular}s`) => (n === 1 ? singular : plural);
