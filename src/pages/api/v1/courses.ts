// GET /api/v1/courses
import { apiView } from "@/lib/api/response";
import { ApiError, param, paramBool, paramInt } from "@/lib/api/params";
import { listRecentCourses, serializeCourse } from "@/lib/api/serializers";

export const { GET, HEAD, OPTIONS, ALL } = apiView("Courses", async ({ searchParams }) => {
  const department = param(searchParams, "department", { default: null });
  const reviews = paramBool(searchParams, "reviews", { default: false });
  const limit = paramInt(searchParams, "limit", { default: 100, min: 0, max: 100 });
  const offset = paramInt(searchParams, "offset", { default: 0, min: 0 });
  if (department && [...department].length !== 4) {
    throw new ApiError("department parameter must be 4 characters");
  }
  const courses = await listRecentCourses(department || null, offset, limit);
  return Promise.all(courses.map((c) => serializeCourse(c, reviews)));
});
