// POST only; the form is a modal on /login. Emails the user a link to /profile/resetpassword/<code>.
import crypto from "node:crypto";
import type { APIRoute } from "astro";
import { execute, query, transaction } from "@/lib/db";
import { EMAIL_INVALID, formString, isValidEmail } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/text";

const RESET_LINK_LENGTH = 80;
const RESET_CODE_LIFETIME_MS = 24 * 60 * 60 * 1000;

export const GET: APIRoute = () => new Response(null, { status: 405, headers: { Allow: "POST" } });

export const POST: APIRoute = async ({ request, url }) => {
  const form = await request.formData();
  const email = formString(form, "email");

  let error: string | null = null;
  let users: { id: number; username: string; email: string }[] = [];
  if (!email) error = "Please enter an email address";
  else if (!isValidEmail(email)) error = EMAIL_INVALID;
  else {
    users = await query("SELECT id, username, email FROM home_user WHERE email = ? ORDER BY id LIMIT 2", [email]);
    if (!users.length) error = "There is no account associated with that email";
    else if (users.length > 1) {
      // the missing space after "email." matches the live site's message
      error = "There are multiple accounts associated with this email.Please copy this message and email it along " +
        "with your username to admin@planetterp.com";
    }
  }
  if (error) return Response.json({ success: false, errors: { email: escapeHtml(error) } });

  const user = users[0];
  const resetCode = crypto.randomBytes(RESET_LINK_LENGTH / 2).toString("hex");
  await transaction(async (conn) => {
    // ensure the user only has one reset code active at a time
    await execute("UPDATE home_reset_code SET invalid = 1 WHERE user_id = ?", [user.id], conn);
    await execute(
      "INSERT INTO home_reset_code (user_id, reset_code, expires_at, invalid) VALUES (?, ?, ?, 0)",
      [user.id, resetCode, new Date(Date.now() + RESET_CODE_LIFETIME_MS)],
      conn,
    );
  });

  const site = process.env.SITE_URL ?? import.meta.env.SITE_URL ?? url.origin;
  const emailUrl = `${site.replace(/\/$/, "")}/profile/resetpassword/${resetCode}`;
  const message = `Dear ${escapeHtml(user.username)},<br /><br />A request has been made to reset your password. To do ` +
    `so, please follow <a href="${emailUrl}">this</a> link. ` +
    "<br /><br /> If you did not request a password reset, you may safely disregard this email.";
  sendEmail(user, "Planetterp Password Reset", message);

  return Response.json({ success: true });
};
