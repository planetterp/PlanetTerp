// GET /api/v1/course
import { apiView } from "@/lib/api/response";
import { ApiError, param, paramBool } from "@/lib/api/params";
import { findRecentCourse, serializeCourse } from "@/lib/api/serializers";

export const { GET, HEAD, OPTIONS, ALL } = apiView("Course", async ({ searchParams }) => {
  const name = param(searchParams, "name");
  const reviews = paramBool(searchParams, "reviews", { default: false });
  const course = await findRecentCourse(name);
  if (!course) throw new ApiError("course not found");
  return serializeCourse(course, reviews);
});
