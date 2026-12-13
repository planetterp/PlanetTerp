// GET /contact: permanent redirect to /about (old links)
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ redirect }) => redirect("/about", 301);
