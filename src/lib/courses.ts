// Course queries for the course pages, /courses and the sitemap.
import { query, queryOne } from "./db";

export type Course = {
  id: number;
  name: string;
  department: string;
  course_number: string;
  title: string | null;
  description: string | null;
};

export const getCourse = (name: string) =>
  queryOne<Course>("SELECT id, name, department, course_number, title, description FROM home_course WHERE name = ?", [name]);

/** Recent courses in the same department whose numbers share the first three digits (CMSC131A for CMSC131). */
export const sisterCourses = (course: Course) =>
  query<{ name: string }>(
    `SELECT name FROM home_course
      WHERE is_recent = 1 AND department = ? AND course_number LIKE ? AND id != ?
      ORDER BY name`,
    [course.department, `${course.course_number.slice(0, 3)}%`, course.id],
  );

export type CourseProfessor = {
  name: string;
  slug: string;
  semester_taught: string | null;
  num_reviews: number;
  average_rating: number | null;
};

/**
 * The verified professors who taught a course: one row per professor-course
 * link, so a professor appears once per semester taught. The review count
 * and average are over all of the professor's verified reviews.
 */
export const courseProfessors = (courseId: number) =>
  query<CourseProfessor>(
    `SELECT p.name, p.slug, pc.semester_taught,
            COUNT(r.id) AS num_reviews, AVG(r.rating) AS average_rating
       FROM home_professor_course pc
       JOIN home_professor p ON p.id = pc.professor_id AND p.status = 'verified'
       LEFT JOIN home_review r ON r.professor_id = p.id AND r.status = 'verified'
      WHERE pc.course_id = ?
      GROUP BY pc.id, p.id`,
    [courseId],
  );

/** Every course's name, oldest first. */
export const allCourseNames = async () =>
  (await query<{ name: string }>("SELECT name FROM home_course ORDER BY id")).map((c) => c.name);

export const countCourses = async () => (await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM home_course"))!.n;

/** `limit` course names from `offset`, oldest first. */
export const courseNamesPage = async (offset: number, limit: number) =>
  (await query<{ name: string }>("SELECT name FROM home_course ORDER BY id LIMIT ? OFFSET ?", [limit, offset])).map((c) => c.name);
