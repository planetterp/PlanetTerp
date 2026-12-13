import type { AstroGlobal, APIContext } from "astro";

/** Mod-only pages: login redirect for guests, 403 for others. */
export function requireMod(ctx: Pick<AstroGlobal | APIContext, "locals" | "redirect">): Response | null {
  const user = ctx.locals.user;
  if (!user) return ctx.redirect("/login");
  if (!user.isMod) return new Response("403 Forbidden", { status: 403 });
  return null;
}
