// /api/v1 response helpers, behaving like the previous Django REST Framework
// API (JSON rendering, 400s for validation errors, 405s, OPTIONS metadata, CORS).
import type { APIRoute } from "astro";
import { ApiError } from "./params";
import { pyJson } from "./json";

const ALLOW = "GET, HEAD, OPTIONS";

function headers(): Headers {
  return new Headers({
    "Content-Type": "application/json",
    Allow: ALLOW,
    Vary: "Accept",
    // CORS for everything under /api/v
    "Access-Control-Allow-Origin": "*",
  });
}

export function apiJson(data: unknown, status = 200): Response {
  return new Response(pyJson(data), { status, headers: headers() });
}

/**
 * Build the handlers for an API view: GET runs `handler` (ApiError -> 400),
 * HEAD mirrors GET, OPTIONS returns DRF's SimpleMetadata, and other methods
 * return 405. (In `astro dev`, Vite answers OPTIONS itself with a 204.)
 */
export function apiView(name: string, handler: (url: URL) => Promise<unknown>) {
  const GET: APIRoute = async ({ url }) => {
    try {
      return apiJson(await handler(url));
    } catch (e) {
      if (e instanceof ApiError) return apiJson({ error: e.message }, 400);
      throw e;
    }
  };
  const OPTIONS: APIRoute = () =>
    apiJson({ name, description: "", renders: ["application/json"], parses: ["application/json"] });
  const ALL: APIRoute = ({ request }) =>
    apiJson({ detail: `Method "${request.method}" not allowed.` }, 405);
  // HEAD is GET without a body (the server drops it)
  return { GET, HEAD: GET, OPTIONS, ALL };
}
