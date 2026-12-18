import { defineMiddleware } from "astro:middleware";
import { getActionContext } from "astro:actions";
import { getSessionUser } from "./lib/auth";
import type { AddProfessorResult } from "./actions";

export const onRequest = defineMiddleware(async (context, next) => {
  const { cookies, locals, isPrerendered } = context;
  if (isPrerendered) return next();
  locals.user = await getSessionUser(cookies);
  locals.colorScheme = cookies.get("color_scheme")?.value === "dark" ? "dark" : "light";

  // The Add Professor/TA dialog's form posts to whatever page it's on. Saved:
  // go to the home page, which says so. Errors: show that page again, as a
  // GET so the page doesn't take the post for its own form, with the dialog
  // open (Layout reads the result).
  const { action, setActionResult, serializeActionResult } = getActionContext(context);
  if (action?.name === "addProfessor" && action.calledFrom === "form") {
    const result = await action.handler();
    if ((result.data as AddProfessorResult | undefined)?.added) return context.redirect("/?added=professor", 303);
    setActionResult(action.name, serializeActionResult(result));
    const url = new URL(context.url);
    url.searchParams.delete("_action");
    return next(new Request(url, { method: "GET", headers: context.request.headers }));
  }
  return next();
});
