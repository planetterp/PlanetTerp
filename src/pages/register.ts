// POST only; the form lives on /login.
import type { APIRoute } from "astro";
import { queryOne } from "@/lib/db";
import { escapeHtml } from "@/lib/text";
import {
  createUser, EMAIL_INVALID, formString, getUserById, isValidEmail, login, maxLengthError,
  normalizeEmail, passwordFormError, passwordModelError,
} from "@/lib/auth";

const USERNAME_RE = /^[\p{L}\p{N}_]+$/u; // python's unicode `^[\w\d]+$`
const USERNAME_TAKEN = "A user with that username already exists.";
const EMAIL_TAKEN =
  'A user with that email already exists. If you forgot your <br /> password, please <a href="#" data-toggle="modal" ' +
  'data-target="#password-reset-modal" style="color: red;"> <strong>reset your password</strong></a> or login on the left.';

export const GET: APIRoute = () => new Response(null, { status: 405, headers: { Allow: "POST" } });

export const POST: APIRoute = async ({ request, cookies }) => {
  const form = await request.formData();
  const username = formString(form, "username");
  const rawEmail = formString(form, "email");
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  const password = formString(form, "password");
  const errors: Record<string, string> = {};

  // username: form field checks, then model validators, then uniqueness
  if (!username) errors.username = "You must enter a username";
  else {
    const tooLong = maxLengthError(username, 22);
    if (tooLong) errors.username = tooLong;
    else if (!USERNAME_RE.test(username)) errors.username = "Username can only contain alphanumeric characters and underscores";
    else if ([...username].length < 2) errors.username = "Username must be at least 2 characters";
    else if (await queryOne("SELECT 1 FROM home_user WHERE username = ?", [username])) errors.username = USERNAME_TAKEN;
  }

  if (email !== null) {
    if (!isValidEmail(rawEmail)) errors.email = EMAIL_INVALID;
    else {
      const tooLong = maxLengthError(rawEmail, 254);
      if (tooLong) errors.email = tooLong;
      else if (await queryOne("SELECT 1 FROM home_user WHERE email = ?", [email])) errors.email = EMAIL_TAKEN;
    }
  }

  const pwError = passwordFormError(password) ?? passwordModelError(password);
  if (pwError) errors.password = pwError;

  if (Object.keys(errors).length) {
    // escape everything but our own trusted html message
    for (const k in errors) if (errors[k] !== EMAIL_TAKEN) errors[k] = escapeHtml(errors[k]);
    return Response.json({ success: false, errors });
  }

  let id: number;
  try {
    id = await createUser(username, email, password);
  } catch (e: any) {
    if (e?.code !== "ER_DUP_ENTRY") throw e;
    // lost a race with another registration
    const field = /email'$/.test(String(e.sqlMessage ?? "")) ? "email" : "username";
    return Response.json({ success: false, errors: { [field]: field === "email" ? EMAIL_TAKEN : USERNAME_TAKEN } });
  }
  await login(cookies, (await getUserById(id))!);
  return Response.json({ success: true });
};
