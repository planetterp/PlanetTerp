// Professor queries for the professor pages, /professors, the Add
// Professor/TA form and the sitemap. Moderators' changes to professors are in
// admin.ts.
import { execute, query, queryOne, transaction } from "./db";
import { RECENT_SQL } from "./grades";
import { createReview, type NewReview } from "./reviews";

export type Professor = { id: number; name: string; slug: string; type: string; created_at: Date };

/** A verified professor by slug, the only kind with a page. */
export const getVerifiedProfessor = (slug: string) =>
  queryOne<Professor>("SELECT id, name, slug, type, created_at FROM home_professor WHERE status = 'verified' AND slug = ?", [slug]);

/** Every course a professor is linked to, by name. */
export const coursesTaught = (professorId: number) =>
  query<{ name: string; is_recent: number }>(
    `SELECT DISTINCT c.name, c.is_recent FROM home_course c
       JOIN home_professor_course pc ON pc.course_id = c.id
      WHERE pc.professor_id = ? ORDER BY c.name`,
    [professorId],
  );

/** The names of the courses a professor has recent grade data for. */
export const coursesGraded = async (professorId: number) =>
  (await query<{ name: string }>(
    `SELECT DISTINCT c.name FROM home_grade g JOIN home_course c ON c.id = g.course_id
      WHERE g.professor_id = ? AND ${RECENT_SQL()} ORDER BY c.name`,
    [professorId],
  )).map((c) => c.name);

export const allVerifiedProfessors = () =>
  query<{ name: string; slug: string }>("SELECT name, slug FROM home_professor WHERE status = 'verified'");

/**
 * Add a professor or TA, pending until a moderator verifies them, with its
 * first review, together.
 */
export async function addProfessor(professor: { name: string; type: string }, review: Omit<NewReview, "professorId">): Promise<void> {
  await transaction(async (conn) => {
    const added = await execute(
      "INSERT INTO home_professor (name, slug, type, status, created_at) VALUES (?, NULL, ?, 'pending', ?)",
      [professor.name, professor.type, new Date()],
      conn,
    );
    await createReview({ ...review, professorId: added.insertId }, conn);
  });
}

export const countVerifiedProfessors = async () =>
  (await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM home_professor WHERE status = 'verified'"))!.n;

/** `limit` verified professors' slugs from `offset`, oldest first. */
export const professorSlugsPage = async (offset: number, limit: number) =>
  (await query<{ slug: string }>(
    "SELECT slug FROM home_professor WHERE status = 'verified' ORDER BY id LIMIT ? OFFSET ?",
    [limit, offset],
  )).map((p) => p.slug);
