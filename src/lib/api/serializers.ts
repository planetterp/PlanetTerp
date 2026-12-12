// /api/v1 output. Existing API clients depend on it, so field names, field
// order, value types and row order match the previous (Django REST Framework)
// implementation exactly, including queries without ORDER BY where it had none.
import { query, queryOne } from "@/lib/db";
import { pyFloat, type PyFloat } from "./json";

const GRADE_FILTER_RECENT = "`semester` >= '201201'";

// Average GPA exactly as the previous API computed it. Its MySQL driver sent float
// params as `3.7e0`, so MySQL computes in DOUBLE (not DECIMAL); keep that,
// and keep the left-to-right association, so results are bit-identical.
const GPA_WEIGHTS: [string, string][] = [
  ["APLUS", "4"], ["A", "4"], ["AMINUS", "3.7e0"],
  ["BPLUS", "3.3e0"], ["B", "3"], ["BMINUS", "2.7e0"],
  ["CPLUS", "2.3e0"], ["C", "2"], ["CMINUS", "1.7e0"],
  ["DPLUS", "1.3e0"], ["D", "1"], ["DMINUS", "0.7e0"],
];
const leftAssoc = (terms: string[]) => terms.reduce((acc, t) => `(${acc} + ${t})`);
const AVERAGE_GPA_SQL =
  `(${leftAssoc(GPA_WEIGHTS.map(([c, w]) => `(SUM(\`${c}\`) * ${w})`))} / ` +
  `${leftAssoc([...GPA_WEIGHTS.map(([c]) => `SUM(\`${c}\`)`), "SUM(`F`)", "SUM(`W`)"])})`;

type CourseRow = {
  id: number;
  department: string;
  course_number: string;
  name: string;
  title: string | null;
  credits: number | null;
  description: string | null;
  is_recent: number;
  geneds: unknown;
};
type ProfessorRow = { id: number; name: string; slug: string | null; type: string };

const COURSE_COLUMNS = "c.id, c.department, c.course_number, c.name, c.title, c.credits, c.description, c.is_recent, c.geneds";
const PROFESSOR_COLUMNS = "p.id, p.name, p.slug, p.type";

const parseJson = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v ?? null);

// DRF DateTimeField (USE_TZ, UTC): isoformat() with microseconds only if nonzero, "+00:00" -> "Z"
const CREATED_SQL = "DATE_FORMAT(r.created_at, '%Y-%m-%dT%H:%i:%s.%f') AS created";
const isoformat = (s: string) => `${s.replace(/\.000000$/, "")}Z`;

type ReviewRow = {
  professor: string;
  course: string | null;
  review: string;
  rating: number;
  expected_grade: string | null;
  created: string;
};

function serializeReview(r: ReviewRow) {
  return {
    professor: r.professor,
    course: r.course,
    review: r.review,
    rating: r.rating,
    // older API versions returned "" for null
    expected_grade: r.expected_grade ?? "",
    created: isoformat(r.created),
  };
}

const REVIEW_COLUMNS = `p.name AS professor, c.name AS course, r.content AS review, r.rating, r.grade AS expected_grade, ${CREATED_SQL}`;

async function courseAverageGpa(courseId: number): Promise<PyFloat | null> {
  const row = await queryOne<{ average_gpa: number | null }>(
    `SELECT ${AVERAGE_GPA_SQL} AS average_gpa FROM home_grade WHERE (${GRADE_FILTER_RECENT} AND course_id = ?)`,
    [courseId],
  );
  return pyFloat(row?.average_gpa);
}

async function courseProfessors(courseId: number): Promise<string[]> {
  // course.professors through home_professor_course; duplicates are kept, as the previous API did
  const rows = await query<{ name: string }>(
    `SELECT p.name FROM home_professor p INNER JOIN home_professor_course pc ON (p.id = pc.professor_id)
     WHERE (pc.course_id = ? AND p.status = 'verified')`,
    [courseId],
  );
  return rows.map((r) => r.name);
}

async function courseReviews(courseId: number) {
  const rows = await query<ReviewRow>(
    `SELECT ${REVIEW_COLUMNS} FROM home_review r
     INNER JOIN home_course c ON (r.course_id = c.id)
     INNER JOIN home_professor p ON (r.professor_id = p.id)
     WHERE (r.course_id = ? AND r.status = 'verified')`,
    [courseId],
  );
  return rows.map(serializeReview);
}

/** A course, optionally with its reviews. */
export async function serializeCourse(course: CourseRow, reviews: boolean) {
  const [average_gpa, professors, reviewList] = await Promise.all([
    courseAverageGpa(course.id),
    courseProfessors(course.id),
    reviews ? courseReviews(course.id) : null,
  ]);
  return {
    average_gpa,
    professors,
    ...(reviews ? { reviews: reviewList } : {}),
    department: course.department,
    course_number: course.course_number,
    name: course.name,
    title: course.title,
    credits: course.credits,
    description: course.description,
    is_recent: !!course.is_recent,
    geneds: parseJson(course.geneds),
  };
}

async function professorAverageRating(professorId: number): Promise<PyFloat | null> {
  const row = await queryOne<{ average_rating: number | null }>(
    "SELECT (SUM(rating) / COUNT(*)) AS average_rating FROM home_review WHERE (status = 'verified' AND professor_id = ?)",
    [professorId],
  );
  return pyFloat(row?.average_rating);
}

async function professorCourses(professorId: number): Promise<string[]> {
  // professor.course_set: all courses (not only recent), duplicates kept
  const rows = await query<{ name: string }>(
    `SELECT c.name FROM home_course c INNER JOIN home_professor_course pc ON (c.id = pc.course_id)
     WHERE pc.professor_id = ?`,
    [professorId],
  );
  return rows.map((r) => r.name);
}

async function professorReviews(professorId: number) {
  const rows = await query<ReviewRow>(
    `SELECT ${REVIEW_COLUMNS} FROM home_review r
     LEFT OUTER JOIN home_course c ON (r.course_id = c.id)
     INNER JOIN home_professor p ON (r.professor_id = p.id)
     WHERE (r.professor_id = ? AND r.status = 'verified')`,
    [professorId],
  );
  return rows.map(serializeReview);
}

/** A professor, optionally with their reviews. */
export async function serializeProfessor(professor: ProfessorRow, reviews: boolean) {
  const [courses, average_rating, reviewList] = await Promise.all([
    professorCourses(professor.id),
    professorAverageRating(professor.id),
    reviews ? professorReviews(professor.id) : null,
  ]);
  return {
    courses,
    average_rating,
    // maintain backwards compatibility
    type: professor.type === "TA" ? "ta" : professor.type,
    ...(reviews ? { reviews: reviewList } : {}),
    name: professor.name,
    slug: professor.slug,
  };
}

export async function findRecentCourse(name: string): Promise<CourseRow | undefined> {
  return queryOne<CourseRow>(
    `SELECT ${COURSE_COLUMNS} FROM home_course c WHERE (c.is_recent AND c.name = ?) ORDER BY c.id ASC LIMIT 1`,
    [name],
  );
}

export async function findVerifiedProfessor(name: string): Promise<ProfessorRow | undefined> {
  return queryOne<ProfessorRow>(
    `SELECT ${PROFESSOR_COLUMNS} FROM home_professor p WHERE (p.status = 'verified' AND p.name = ?) ORDER BY p.id ASC LIMIT 1`,
    [name],
  );
}

export async function listRecentCourses(department: string | null, offset: number, limit: number) {
  if (limit === 0) return [];
  const where = department ? "(c.is_recent AND c.department = ?)" : "c.is_recent";
  return query<CourseRow>(
    `SELECT ${COURSE_COLUMNS} FROM home_course c WHERE ${where} LIMIT ? OFFSET ?`,
    department ? [department, limit, offset] : [limit, offset],
  );
}

export async function listVerifiedProfessors(type: string | null, offset: number, limit: number) {
  if (limit === 0) return [];
  const where = type ? "(p.status = 'verified' AND p.type = ?)" : "p.status = 'verified'";
  return query<ProfessorRow>(
    `SELECT ${PROFESSOR_COLUMNS} FROM home_professor p WHERE ${where} LIMIT ? OFFSET ?`,
    type ? [type, limit, offset] : [limit, offset],
  );
}

/** Grade rows for /api/v1/grades. */
export async function listGrades(f: { courseId?: number; professorId?: number; semester?: string; section?: string }) {
  const where = ["g.semester >= '201201'"];
  const params: unknown[] = [];
  if (f.courseId !== undefined) { where.push("g.course_id = ?"); params.push(f.courseId); }
  if (f.professorId !== undefined) { where.push("g.professor_id = ?"); params.push(f.professorId); }
  if (f.semester !== undefined) { where.push("g.semester = ?"); params.push(f.semester); }
  if (f.section !== undefined) { where.push("g.section = ?"); params.push(f.section); }
  const rows = await query<Record<string, any>>(
    `SELECT c.name AS course, p.name AS professor, g.semester, g.section,
            g.APLUS, g.A, g.AMINUS, g.BPLUS, g.B, g.BMINUS, g.CPLUS, g.C, g.CMINUS,
            g.DPLUS, g.D, g.DMINUS, g.F, g.W, g.OTHER
     FROM home_grade g
     INNER JOIN home_course c ON (g.course_id = c.id)
     LEFT OUTER JOIN home_professor p ON (g.professor_id = p.id)
     WHERE (${where.join(" AND ")})`,
    params,
  );
  return rows.map((g) => ({
    course: g.course,
    professor: g.professor,
    semester: g.semester,
    section: g.section,
    "A+": g.APLUS, A: g.A, "A-": g.AMINUS,
    "B+": g.BPLUS, B: g.B, "B-": g.BMINUS,
    "C+": g.CPLUS, C: g.C, "C-": g.CMINUS,
    "D+": g.DPLUS, D: g.D, "D-": g.DMINUS,
    F: g.F, W: g.W, Other: g.OTHER,
  }));
}
