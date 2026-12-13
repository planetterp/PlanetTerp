import type { APIRoute } from "astro";
import { logout } from "@/lib/auth";

export const GET: APIRoute = ({ cookies, locals, redirect }) => {
  if (!locals.user) return redirect("/login");
  logout(cookies);
  return redirect("/");
};
