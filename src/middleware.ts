import { defineMiddleware } from "astro:middleware";
import { getSessionUser } from "./lib/auth";

export const onRequest = defineMiddleware(async ({ cookies, locals, isPrerendered }, next) => {
  if (isPrerendered) return next();
  locals.user = await getSessionUser(cookies);
  locals.colorScheme = cookies.get("color_scheme")?.value === "dark" ? "dark" : "light";
  return next();
});
