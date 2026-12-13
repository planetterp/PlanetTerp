// Review queries and helpers (Review model, reviews tables, review forms).
import { execute, query } from "./db";
import { COURSE_CODE_REGEX, escapeHtml } from "./text";

export const REVIEW_GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F", "P", "W", "XF"] as const;
const VOWEL_GRADES = ["A", "A-", "A+", "F", "XF"];
export const gradeArticle = (grade: string) => (VOWEL_GRADES.includes(grade) ? "an" : "a");

export type ReviewStatus = "verified" | "pending" | "rejected";

export type ReviewRow = {
  id: number;
  content: string;
  /** escaped content with course codes linked */
  contentHtml: string;
  rating: number;
  grade: string | null;
  status: ReviewStatus;
  anonymous: number;
  from_ourumd: number;
  created_at: Date;
  professor_id: number;
  professor_name: string;
  professor_slug: string | null;
  course_id: number | null;
  course_name: string | null;
  user_id: number | null;
  username: string | null;
};

export type ReviewOrder = "newest" | "oldest" | "rating_desc" | "rating_asc";
const ORDER_SQL: Record<ReviewOrder, string> = {
  newest: "r.created_at DESC, r.id DESC",
  oldest: "r.created_at ASC, r.id ASC",
  rating_desc: "r.rating DESC, r.created_at DESC",
  rating_asc: "r.rating ASC, r.created_at DESC",
};

/** The "Rating" button's order: as loaded (newest first), highest first, lowest first. */
export type ReviewSort = "normal" | "desc" | "asc";

/**
 * The sort and filter of a reviews table, from the address: ?sort=desc and
 * ?course=CMSC131 (a professor's page) or ?professor=<id> (a course's).
 * ReviewsControls.astro sets them; ReviewsTable.astro applies them.
 */
export type ReviewView = { sort: ReviewSort; filterBy: "course" | "professor"; filter: string };
export function reviewView(params: URLSearchParams, filterBy: ReviewView["filterBy"]): ReviewView {
  const sort = params.get("sort");
  return { sort: sort === "desc" || sort === "asc" ? sort : "normal", filterBy, filter: params.get(filterBy) ?? "" };
}
/** What the filter compares with a review. */
export const reviewFilterValue = (r: Pick<ReviewRow, "course_name" | "professor_id">, filterBy: ReviewView["filterBy"]) =>
  filterBy === "course" ? (r.course_name ?? "") : String(r.professor_id);

export async function getReviews(opts: {
  userId?: number;
  professorId?: number;
  courseId?: number;
  status?: ReviewStatus;
  order?: ReviewOrder;
}): Promise<ReviewRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.userId != null) { where.push("r.user_id = ?"); params.push(opts.userId); }
  if (opts.professorId != null) { where.push("r.professor_id = ?"); params.push(opts.professorId); }
  if (opts.courseId != null) { where.push("r.course_id = ?"); params.push(opts.courseId); }
  if (opts.status) { where.push("r.status = ?"); params.push(opts.status); }

  const rows = await query<Omit<ReviewRow, "contentHtml">>(
    `SELECT r.id, r.content, r.rating, r.grade, r.status, r.anonymous, r.from_ourumd, r.created_at,
            r.professor_id, p.name AS professor_name, p.slug AS professor_slug,
            r.course_id, c.name AS course_name, r.user_id, u.username
       FROM home_review r
       JOIN home_professor p ON p.id = r.professor_id
       LEFT JOIN home_course c ON c.id = r.course_id
       LEFT JOIN home_user u ON u.id = r.user_id
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY ${ORDER_SQL[opts.order ?? "newest"]}`,
    params,
  );
  return withCourseLinks(rows);
}

/** Batch version of Review#get_content_with_course_links: one query for all reviews. */
export async function withCourseLinks<T extends { content: string }>(rows: T[]): Promise<(T & { contentHtml: string })[]> {
  const escaped = rows.map((r) => escapeHtml(r.content));
  const codes = new Set<string>();
  for (const html of escaped) for (const m of html.match(COURSE_CODE_REGEX) ?? []) codes.add(m);
  const known = codes.size
    ? new Set((await query<{ name: string }>("SELECT name FROM home_course WHERE is_recent = 1 AND name IN (?)", [[...codes]])).map((r) => r.name))
    : new Set<string>();
  return rows.map((r, i) => {
    let html = escaped[i];
    const seen = new Set<string>();
    for (const code of html.match(COURSE_CODE_REGEX) ?? []) {
      if (known.has(code) && !seen.has(code)) {
        seen.add(code);
        html = html.replaceAll(code, `<a href="/course/${code}">${code}</a>`);
      }
    }
    return { ...r, contentHtml: html };
  });
}

export type NewReview = {
  professorId: number;
  courseId: number | null;
  userId: number | null;
  content: string;
  rating: number;
  grade: string | null;
  anonymous: boolean;
};

export async function createReview(r: NewReview, db?: Parameters<typeof execute>[2]): Promise<number> {
  const now = new Date();
  const result = await execute(
    `INSERT INTO home_review
       (professor_id, course_id, user_id, updater_id, content, rating, grade, status, anonymous, from_ourumd, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, 'pending', ?, 0, ?, ?)`,
    [r.professorId, r.courseId, r.userId, r.content, r.rating, r.grade, r.anonymous ? 1 : 0, now, now],
    db,
  );
  return result.insertId;
}

/** MM/DD/YYYY (UTC). */
export function formatDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/${d.getUTCFullYear()}`;
}

export const isCovidReview = (d: Date) =>
  d >= new Date(Date.UTC(2020, 2, 10)) && d < new Date(Date.UTC(2021, 7, 31));
