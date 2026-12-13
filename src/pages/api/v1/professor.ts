// GET /api/v1/professor
import { apiView } from "@/lib/api/response";
import { ApiError, param, paramBool } from "@/lib/api/params";
import { findVerifiedProfessor, serializeProfessor } from "@/lib/api/serializers";

export const { GET, HEAD, OPTIONS, ALL } = apiView("Professor", async ({ searchParams }) => {
  const name = param(searchParams, "name");
  const reviews = paramBool(searchParams, "reviews", { default: false });
  const professor = await findVerifiedProfessor(name);
  if (!professor) throw new ApiError("professor not found");
  return serializeProfessor(professor, reviews);
});
