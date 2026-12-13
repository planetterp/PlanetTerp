// Login required; honors ?next=.
import type { APIRoute } from "astro";
import { loginUrl, logout, safeNext } from "@/lib/auth";

export const GET: APIRoute = ({ url, cookies, locals, redirect }) => {
  if (!locals.user) return redirect(loginUrl(url));
  logout(cookies);
  return redirect(safeNext(url.searchParams.get("next"), "/"));
};
