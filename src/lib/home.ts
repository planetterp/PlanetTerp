// The home page's counts, cached for a week.
// Defined here rather than in index.astro, because a page's frontmatter runs on
// every request, so a cache created there would start empty each time.
import { cached, WEEK } from "./cache";
import { queryOne } from "./db";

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
