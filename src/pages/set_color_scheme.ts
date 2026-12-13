import type { APIRoute } from "astro";

// Sets the color scheme cookie, then goes back to the page the footer form was
// on (its `next` field), or the home page.
export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const scheme = form.get("scheme") === "dark" ? "dark" : "light";
  cookies.set("color_scheme", scheme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  const next = String(form.get("next") ?? "");
  // only a path on this site, never another site ("//host" or "/\\host")
  return redirect(/^\/(?![/\\])/.test(next) ? next : "/", 303);
};
