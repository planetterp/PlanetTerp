// GET /api/v1
import { apiView } from "@/lib/api/response";

export const { GET, HEAD, OPTIONS, ALL } = apiView("Meta", async (url) => ({
  version: 1,
  documentation: `${url.origin}/api`,
}));
