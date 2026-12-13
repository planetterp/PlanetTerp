import type { APIRoute } from "astro";

export const POST: APIRoute = async ({ request, cookies }) => {
  const form = await request.formData();
  const scheme = form.get("scheme") === "dark" ? "dark" : "light";
  cookies.set("color_scheme", scheme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return new Response(null, { status: 200 });
};
