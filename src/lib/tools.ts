// Server-side data for /grades and /tools/*.
import { cached } from "./cache";
import { query, queryOne } from "./db";
import { averageGpaSql, EXCLUDE_PF_SQL, RECENT_SQL } from "./grades";
import { Semester } from "./semester";
import type { TableCell } from "./data-table";

export const GENEDS = [
  "FSAW", "FSAR", "FSMA", "FSOC", "FSPW", "DSHS", "DSHU", "DSNS", "DSNL",
  "DSSP", "DVCC", "DVUP", "SCIS",
] as const;

const fixed2 = (n: number) => n.toFixed(2);

// grade data only changes when new grades are imported
const WEEK = 60 * 60 * 24 * 7;

// ---------------------------------------------------------------------------
// /grades

/** A recent course by name, or undefined. */
export async function findRecentCourse(name: string) {
  return queryOne<{ id: number; name: string }>(
    "SELECT id, name FROM home_course WHERE is_recent = 1 AND name = ? LIMIT 1",
    [name],
  );
}

/** Course search: an error message, or null if valid. */
export async function validateCourse(name: string): Promise<string | null> {
  const course = await findRecentCourse(name);
  if (!course) return "We don't have record of that course";
  const grade = await queryOne("SELECT 1 FROM home_grade WHERE course_id = ? LIMIT 1", [course.id]);
  if (!grade) return "No grade data available for that course";
  return null;
}

/** Professor search: an error message, or null if valid. */
export async function validateProfessor(name: string): Promise<string | null> {
  const professor = await queryOne<{ id: number }>(
    "SELECT id FROM home_professor WHERE status = 'verified' AND name = ? LIMIT 1",
    [name],
  );
  if (!professor) return "We don't have record of that professor";
  const grade = await queryOne("SELECT 1 FROM home_grade WHERE professor_id = ? LIMIT 1", [professor.id]);
  if (!grade) return "No grade data available for that professor";
  return null;
}

/** Semester choices: [value, label] pairs, newest first. */
export async function semesterChoices(courseName: string | null): Promise<[string, string][]> {
  let rows: { semester: string }[];
  if (courseName) {
    rows = await query(
      `SELECT DISTINCT g.semester FROM home_grade g
        JOIN home_course c ON c.id = g.course_id AND c.is_recent = 1
       WHERE c.name = ? ORDER BY g.semester DESC`,
      [courseName],
    );
  } else {
    rows = await query("SELECT DISTINCT semester FROM home_grade ORDER BY semester DESC");
  }
  return rows.map(({ semester }) => [semester, new Semester(semester).name()]);
}

/** Section choices for a course in a semester. */
export async function sectionChoices(courseName: string, semester: string): Promise<string[]> {
  const rows = await query<{ section: string }>(
    `SELECT DISTINCT g.section FROM home_grade g
      JOIN home_course c ON c.id = g.course_id AND c.is_recent = 1
     WHERE c.name = ? AND g.semester = ? ORDER BY g.section`,
    [courseName, semester],
  );
  return rows.map((r) => r.section);
}

// ---------------------------------------------------------------------------
// /tools/popularcourses, /tools/gradeinflation

/** [[num_students...], [course_name...]], most popular first. */
export async function popularCourses(search: string): Promise<[number[], string[]]> {
  const rows = await query<{ name: string; num_students: number }>(
    `SELECT c.name, SUM(g.num_students) AS num_students
       FROM home_grade g JOIN home_course c ON c.id = g.course_id
      WHERE ${RECENT_SQL()} AND c.name LIKE ?
      GROUP BY c.name
      ORDER BY num_students DESC`,
    [`%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`],
  );
  return [rows.map((r) => r.num_students), rows.map((r) => r.name)];
}

/**
 * [[semester labels], [average gpas]] over all
 * semesters (not just recent ones), P/F included. `search` is "" for all
 * courses, a 4-letter department, or a course name. Returns a string error
 * message on bad input.
 */
export async function gradeInflation(search: string): Promise<[string[], string[]] | string> {
  if (![0, 4, 5, 6, 7, 8].includes(search.length)) return "Invalid department or course.";

  let join = "";
  let where = "";
  const params: unknown[] = [];
  if (search.length === 4) {
    join = "JOIN home_course c ON c.id = g.course_id";
    where = "WHERE c.department = ?";
    params.push(search);
  } else if (search.length > 4) {
    const course = await findRecentCourse(search);
    if (!course) return "Course does not exist.";
    where = "WHERE g.course_id = ?";
    params.push(course.id);
  }

  const rows = await query<{ semester: string; average_gpa: number | null }>(
    `SELECT g.semester, ${averageGpaSql()} AS average_gpa
       FROM home_grade g ${join} ${where}
      GROUP BY g.semester ORDER BY g.semester`,
    params,
  );
  const labels: string[] = [];
  const data: string[] = [];
  for (const row of rows) {
    // semesters graded entirely "other" have no gpa
    if (row.average_gpa == null) continue;
    labels.push(new Semester(row.semester).name({ short: true, yearFirst: true }));
    data.push(fixed2(row.average_gpa));
  }
  return [labels, data];
}

// ---------------------------------------------------------------------------
// Table data for /tools/coursedifficulty and /tools/geneds

/** Course difficulty by course: [link, gpa, num students]. Cached for a week. */
export const courseDifficultyCourses = cached(async (): Promise<TableCell[][]> => {
  const rows = await query<{ name: string; total_students: number; average_gpa: number | null }>(
    `SELECT c.name, SUM(g.num_students) AS total_students, ${averageGpaSql()} AS average_gpa
       FROM home_grade g JOIN home_course c ON c.id = g.course_id
      WHERE ${RECENT_SQL()} AND ${EXCLUDE_PF_SQL()}
      GROUP BY c.name
     HAVING total_students >= 100
      ORDER BY c.name`,
  );
  // courses graded entirely "other" have a null or 0 gpa; skip them
  return rows
    .filter((r) => r.average_gpa)
    .map((r): TableCell[] => [{ text: r.name, href: `/course/${r.name}`, newTab: true }, fixed2(r.average_gpa!), r.total_students]);
}, WEEK);

/** Course difficulty by department: [link, gpa, num students]. Cached for a week. */
export const courseDifficultyDepartments = cached(async (): Promise<TableCell[][]> => {
  const rows = await query<{ department: string; num_students: number; average_gpa: number | null }>(
    `SELECT c.department, SUM(g.num_students) AS num_students, ${averageGpaSql()} AS average_gpa
       FROM home_grade g JOIN home_course c ON c.id = g.course_id
      WHERE ${RECENT_SQL()} AND ${EXCLUDE_PF_SQL()}
      GROUP BY c.department
     HAVING num_students >= 100
      ORDER BY c.department`,
  );
  return rows
    .filter((r) => r.average_gpa != null)
    .map((r): TableCell[] => [
      { text: r.department, href: `/search?query=${encodeURIComponent(r.department)}`, newTab: true },
      fixed2(r.average_gpa!),
      r.num_students,
    ]);
}, WEEK);

/**
 * Courses fulfilling every gened in `geneds`:
 * [link, title, credits, gpa or "No grade data available", geneds].
 * This covers all courses (not only recent ones), and the GPA is over recent
 * grades including P/F semesters.
 */
export async function genedCourses(geneds: string[]) {
  const wanted = [...new Set(geneds)].filter((g) => (GENEDS as readonly string[]).includes(g));
  if (!wanted.length) return [];

  const rows = await query<{ name: string; title: string | null; credits: number | null; geneds: string; average_gpa: number | null }>(
    `SELECT c.name, c.title, c.credits, ge.geneds,
            (SELECT ${averageGpaSql()} FROM home_grade g WHERE g.course_id = c.id AND ${RECENT_SQL()}) AS average_gpa
       FROM (SELECT course_id, GROUP_CONCAT(name) AS geneds
               FROM home_gened GROUP BY course_id
             HAVING SUM(name IN (?)) = ?) ge
       JOIN home_course c ON c.id = ge.course_id`,
    [wanted, wanted.length],
  );
  return rows.map((r): TableCell[] => [
    { text: r.name, href: `/course/${r.name}` },
    r.title,
    r.credits,
    r.average_gpa ? fixed2(r.average_gpa) : "No grade data available",
    r.geneds.replaceAll(",", ", "),
  ]);
}

// ---------------------------------------------------------------------------
// /tools/statistics

/** ToolStatistics.graph_data */
export async function statisticsGraphData() {
  const [ratings, weeks, professors] = await Promise.all([
    query<{ rating: number; n: number }>(
      "SELECT rating, COUNT(*) AS n FROM home_review WHERE status = 'verified' GROUP BY rating",
    ),
    // mode 3 is the ISO 8601 week (Python's isocalendar()[1])
    query<{ week: number; n: number }>(
      "SELECT WEEK(created_at, 3) AS week, COUNT(*) AS n FROM home_review WHERE status = 'verified' GROUP BY week",
    ),
    query<{ total: number; n: number }>(
      `SELECT SUM(r.rating) AS total, COUNT(*) AS n
         FROM home_professor p JOIN home_review r ON r.professor_id = p.id AND r.status = 'verified'
        WHERE p.status = 'verified'
        GROUP BY p.id`,
    ),
  ]);

  const reviewRatings: number[] = Array(5).fill(0);
  for (const { rating, n } of ratings) if (rating >= 1 && rating <= 5) reviewRatings[rating - 1] += n;

  // there are 53 weeks in some ISO years
  const reviewDates: number[] = Array(53).fill(0);
  for (const { week, n } of weeks) reviewDates[week - 1] += n;

  // each of 1-2, 2-3, 3-4, 4-5 split into 10 buckets, plus one for exactly 5.0
  const professorRatings: number[] = Array(10 * 4 + 1).fill(0);
  for (const { total, n } of professors) {
    const rating = total / n;
    // (rating - 1) / 0.1 in floating point, so ratings land in the same buckets as before
    professorRatings[Math.floor((rating - 1) / 0.1)] += 1;
  }

  return { reviewRatings, reviewDates, professorRatings };
}
