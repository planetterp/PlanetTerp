// GET /api/v1/professors
import { apiView } from "@/lib/api/response";
import { param, paramBool, paramInt } from "@/lib/api/params";
import { listVerifiedProfessors, serializeProfessor } from "@/lib/api/serializers";

export const { GET, HEAD, OPTIONS, ALL } = apiView("Professors", async ({ searchParams }) => {
  let type = param(searchParams, "type", { default: null, options: ["professor", "ta"] });
  const reviews = paramBool(searchParams, "reviews", { default: false });
  const limit = paramInt(searchParams, "limit", { default: 100, min: 0, max: 100 });
  const offset = paramInt(searchParams, "offset", { default: 0, min: 0 });
  // keep backwards compatibility
  if (type === "ta") type = "TA";
  const professors = await listVerifiedProfessors(type, offset, limit);
  return Promise.all(professors.map((p) => serializeProfessor(p, reviews)));
});
