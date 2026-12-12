import { cached } from "./cache";
import { query, queryOne } from "./db";
import { PF_SEMESTERS, RECENT_GRADE_SEMESTER } from "./semester";

// Letter grades plus F, W, and Other.
export const GRADE_COLUMNS = {
  "A+": "APLUS", A: "A", "A-": "AMINUS",
  "B+": "BPLUS", B: "B", "B-": "BMINUS",
  "C+": "CPLUS", C: "C", "C-": "CMINUS",
  "D+": "DPLUS", D: "D", "D-": "DMINUS",
  F: "F", W: "W", Other: "OTHER",
} as const;
export type GradeName = keyof typeof GRADE_COLUMNS;

const GPA_POINTS: [string, number][] = [
  ["APLUS", 4], ["A", 4], ["AMINUS", 3.7],
  ["BPLUS", 3.3], ["B", 3], ["BMINUS", 2.7],
  ["CPLUS", 2.3], ["C", 2], ["CMINUS", 1.7],
  ["DPLUS", 1.3], ["D", 1], ["DMINUS", 0.7],
];
// F and W count as 0.0 quality points; "Other" is excluded from GPA.
const GPA_DENOMINATOR_COLUMNS = [...GPA_POINTS.map(([c]) => c), "F", "W"];

/** SQL expression for average GPA over `alias`'s rows (GradeQuerySet._apply_average_gpa). */
export function averageGpaSql(alias = "g"): string {
  const num = GPA_POINTS.map(([c, p]) => `SUM(${alias}.${c}) * ${p}`).join(" + ");
  const den = GPA_DENOMINATOR_COLUMNS.map((c) => `SUM(${alias}.${c})`).join(" + ");
  return `((${num}) / NULLIF(${den}, 0))`;
}

export const EXCLUDE_PF_SQL = (alias = "g") =>
  `${alias}.semester NOT IN (${PF_SEMESTERS.map((s) => `'${s}'`).join(",")})`;
export const RECENT_SQL = (alias = "g") => `${alias}.semester >= '${RECENT_GRADE_SEMESTER}'`;

const SELECT_TOTALS = [
  `${averageGpaSql()} AS average_gpa`,
  `SUM(g.num_students) AS num_students`,
  ...Object.values(GRADE_COLUMNS).map((c) => `SUM(g.${c}) AS ${c}`),
].join(", ");

type TotalsRow = { average_gpa: number | null; num_students: number | null } & Record<string, number | null>;

/** Percentages (0-100, 2 decimals), shaped for the stacked grade graph. */
export type GradeData = {
  average_gpa: number | null;
  num_students: number | null;
  /** A+, B+, C+, D+ */
  data_plus: number[];
  /** A, B, C, D, F, W, Other */
  data_flat: number[];
  /** A-, B-, C-, D- */
  data_minus: number[];
};

function toGradeData(row: TotalsRow | undefined): GradeData {
  const numStudents = row?.num_students ?? null;
  const pct = (column: string) => {
    if (!numStudents) return 0;
    return Math.round(((row?.[column] ?? 0) / numStudents) * 100 * 100) / 100;
  };
  return {
    average_gpa: row?.average_gpa ?? null,
    num_students: numStudents,
    data_plus: ["APLUS", "BPLUS", "CPLUS", "DPLUS"].map(pct),
    data_flat: ["A", "B", "C", "D", "F", "W", "OTHER"].map(pct),
    data_minus: ["AMINUS", "BMINUS", "CMINUS", "DMINUS"].map(pct),
  };
}

export type GradeFilter = {
  /** professor slug (verified professors only) */
  professor?: string | null;
  /** course name, e.g. CMSC131 */
  course?: string | null;
  /** semester number, e.g. "202108" */
  semester?: string | null;
  section?: string | null;
  pfSemesters?: boolean;
};

// Grade data only changes when grades are imported, so it's cached for a week.
const WEEK = 60 * 60 * 24 * 7;

/** Grade totals for any filter combination. Cached for a week. */
const gradeTotals = cached(async (
  professor: string | null,
  course: string | null,
  semester: string | null,
  section: string | null,
  pfSemesters: boolean,
): Promise<TotalsRow | undefined> => {
  const where: string[] = [];
  const params: unknown[] = [];
  const joins: string[] = [];

  // a specific semester may be older than the "recent" cutoff
  if (!semester) where.push(RECENT_SQL());
  if (professor) {
    joins.push("JOIN home_professor p ON p.id = g.professor_id AND p.status = 'verified'");
    where.push("p.slug = ?");
    params.push(professor);
  }
  if (course) {
    joins.push("JOIN home_course c ON c.id = g.course_id");
    where.push("c.name = ?");
    params.push(course);
  }
  if (semester) {
    where.push("g.semester = ?");
    params.push(semester);
  }
  if (section) {
    where.push("g.section = ?");
    params.push(section);
  }
  if (!pfSemesters) where.push(EXCLUDE_PF_SQL());

  return queryOne<TotalsRow>(
    `SELECT ${SELECT_TOTALS} FROM home_grade g ${joins.join(" ")}
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`,
    params,
  );
}, WEEK);

export async function composeGradeData(f: GradeFilter): Promise<GradeData> {
  const row = await gradeTotals(
    f.professor ?? null, f.course ?? null, f.semester ?? null, f.section ?? null, f.pfSemesters ?? false,
  );
  return toGradeData(row);
}

export type GraphData = { no_pf: GradeData; pf: GradeData };

/** Data for a single course (or all courses). Null if no grades. */
export async function graphData(course: string | null = null): Promise<GraphData | null> {
  const [no_pf, pf] = await Promise.all([
    composeGradeData({ course, pfSemesters: false }),
    composeGradeData({ course, pfSemesters: true }),
  ]);
  return pf.num_students ? { no_pf, pf } : null;
}

/** A professor's graphs, keyed by "All courses" plus each course name. */
export async function professorGraphData(slug: string, courses: string[]): Promise<Record<string, GraphData> | null> {
  const data: Record<string, GraphData> = {};
  for (const course of ["All courses", ...courses]) {
    const c = course === "All courses" ? null : course;
    const [no_pf, pf] = await Promise.all([
      composeGradeData({ professor: slug, course: c, pfSemesters: false }),
      composeGradeData({ professor: slug, course: c, pfSemesters: true }),
    ]);
    data[course] = { no_pf, pf };
  }
  return data["All courses"].pf.num_students ? data : null;
}

/** A professor's grades broken down per course. Cached for a week. */
export const composeCourseGradeData = cached(async (professorName: string, pfSemesters: boolean) => {
  const professor = await queryOne<{ id: number; slug: string }>(
    "SELECT id, slug FROM home_professor WHERE status = 'verified' AND name = ? LIMIT 1",
    [professorName],
  );
  if (!professor) return null;

  const where = [`g.professor_id = ?`, RECENT_SQL()];
  if (!pfSemesters) where.push(EXCLUDE_PF_SQL());

  const [overall, perCourse] = await Promise.all([
    queryOne<TotalsRow>(`SELECT ${SELECT_TOTALS} FROM home_grade g WHERE ${where.join(" AND ")}`, [professor.id]),
    query<TotalsRow & { course_name: string }>(
      `SELECT c.name AS course_name, ${SELECT_TOTALS}
       FROM home_grade g JOIN home_course c ON c.id = g.course_id
       WHERE ${where.join(" AND ")}
       GROUP BY c.name ORDER BY c.name`,
      [professor.id],
    ),
  ]);

  const data: Record<string, GradeData> = {};
  for (const row of perCourse) {
    if (row.num_students && row.average_gpa) data[row.course_name] = toGradeData(row);
  }
  return {
    professor_slug: professor.slug,
    average_gpa: overall?.average_gpa ?? null,
    num_students: overall?.num_students ?? null,
    data,
  };
}, WEEK);
