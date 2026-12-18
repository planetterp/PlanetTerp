// The home and about pages' data: the site's counts and the student
// organizations. The counts are cached for a week, defined here rather than
// in index.astro because a page's frontmatter runs on every request, so a
// cache created there would start empty each time.
import { cached, WEEK } from "./cache";
import { query, queryOne } from "./db";

/** Course, professor, review and grade counts. */
export const homeCounts = cached(
  () =>
    queryOne<{ courses: number; professors: number; reviews: number; grades: number }>(`
      SELECT (SELECT COUNT(*) FROM home_course) AS courses,
             (SELECT COUNT(*) FROM home_professor WHERE status = 'verified') AS professors,
             (SELECT COUNT(*) FROM home_review WHERE status = 'verified') AS reviews,
             (SELECT COUNT(*) FROM home_grade) AS grades`),
  WEEK,
);

export type Organization = { name: string; url: string; alt_text: string; image_file_name: string; width: number; height: number };

/** A student organization to show on the home page, a different one each time. */
export const randomOrganization = () =>
  queryOne<Organization>("SELECT name, url, alt_text, image_file_name, width, height FROM home_organization ORDER BY RAND() LIMIT 1");

export const allOrganizations = () => query<{ name: string; url: string }>("SELECT name, url FROM home_organization");
