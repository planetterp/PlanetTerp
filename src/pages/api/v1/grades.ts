// GET /api/v1/grades
import { apiView } from "@/lib/api/response";
import { ApiError, param, pyInt } from "@/lib/api/params";
import { findRecentCourse, findVerifiedProfessor, listGrades } from "@/lib/api/serializers";

/** A semester parameter as its number string, or null if invalid (same rules as the previous API). */
function parseSemester(s: string): string | null {
  const chars = [...s];
  const year = pyInt(chars.slice(0, 4).join(""));
  const season = pyInt(chars.slice(4, 6).join(""));
  if (year === null || season === null || ![1, 5, 8, 12].includes(season)) return null;
  return `${year}${String(season).padStart(2, "0")}`;
}

export const { GET, HEAD, OPTIONS, ALL } = apiView("Grades", async ({ searchParams }) => {
  const courseName = param(searchParams, "course", { default: null });
  const professorName = param(searchParams, "professor", { default: null });
  const semester = param(searchParams, "semester", { default: null });
  const section = param(searchParams, "section", { default: null });

  if (!courseName && !professorName) {
    throw new ApiError('parameters must include at least one of: "course", "professor"');
  }

  const filter: Parameters<typeof listGrades>[0] = {};
  if (courseName) {
    const course = await findRecentCourse(courseName);
    if (!course) throw new ApiError("course not found");
    filter.courseId = course.id;
  }
  if (professorName) {
    const professor = await findVerifiedProfessor(professorName);
    if (!professor) throw new ApiError("professor not found");
    filter.professorId = professor.id;
  }
  if (semester) {
    const number = parseSemester(semester);
    if (number === null) throw new ApiError(`invalid semester \`${semester}\``);
    filter.semester = number;
  }
  if (section) filter.section = section;

  return listGrades(filter);
});
