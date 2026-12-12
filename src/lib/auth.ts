// Authentication against the existing user tables (home_user, permissions),
// which were created by Django.
//
// Passwords: existing accounts use Django's hash formats: pbkdf2_sha256,
// pbkdf2_sha1, and "bcrypt$<hash>" (older accounts). Anything else, such as
// the unusable "!..." passwords on imported accounts, never matches. New
// hashes are pbkdf2_sha256; older formats are upgraded on successful login.
//
// Sessions: a stateless HMAC-signed cookie holding the user id, expiry, and a
// fingerprint of the password hash, so changing
// a password invalidates every other session.
import crypto from "node:crypto";
import net from "node:net";
import url from "node:url";
import bcrypt from "bcryptjs";
import type { AstroCookies } from "astro";
import { execute, query, queryOne } from "./db";

const PBKDF2_ITERATIONS = 260000;
const SESSION_COOKIE = "pt_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 14; // two weeks

function secretKey(): string {
  const key = process.env.SECRET_KEY ?? import.meta.env?.SECRET_KEY;
  if (!key || key.length < 32) throw new Error("SECRET_KEY must be set to at least 32 characters");
  return key;
}

// ---------------------------------------------------------------- passwords

const safeEqual = (a: string, b: string) => {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
};

function pbkdf2(password: string, salt: string, iterations: number, digest: "sha256" | "sha1"): string {
  const keylen = digest === "sha256" ? 32 : 20;
  return crypto.pbkdf2Sync(password, salt, iterations, keylen, digest).toString("base64");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("base64url").slice(0, 22);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt}$${pbkdf2(password, salt, PBKDF2_ITERATIONS, "sha256")}`;
}

/** Returns whether `password` matches, and whether the stored hash should be upgraded. */
export function checkPassword(password: string, encoded: string): { ok: boolean; needsRehash: boolean } {
  const [algorithm, ...rest] = encoded.split("$");

  if (algorithm === "pbkdf2_sha256" || algorithm === "pbkdf2_sha1") {
    const [iterations, salt, hash] = rest;
    const digest = algorithm === "pbkdf2_sha256" ? "sha256" : "sha1";
    const ok = safeEqual(pbkdf2(password, salt, Number(iterations), digest), hash);
    return { ok, needsRehash: ok && (digest !== "sha256" || Number(iterations) !== PBKDF2_ITERATIONS) };
  }
  if (algorithm === "bcrypt") {
    // "bcrypt$" + the raw bcrypt hash ($2b$...)
    const ok = bcrypt.compareSync(password, encoded.slice("bcrypt$".length));
    return { ok, needsRehash: ok };
  }
  return { ok: false, needsRehash: false };
}

// --------------------------------------------------------------------- users

export type User = {
  id: number;
  username: string;
  email: string | null;
  password: string;
  is_superuser: number;
  is_staff: number;
  is_active: number;
  send_review_email: number;
  from_ourumd: number;
  date_joined: Date;
  last_login: Date | null;
  /** has the "home.mod" permission (planetterp site moderator) */
  isMod: boolean;
};

const MOD_PERMISSION_SQL = `
  SELECT 1 FROM home_user_user_permissions up
    JOIN auth_permission p ON p.id = up.permission_id
   WHERE up.user_id = u.id AND p.codename = 'mod'
  UNION
  SELECT 1 FROM home_user_groups ug
    JOIN auth_group_permissions gp ON gp.group_id = ug.group_id
    JOIN auth_permission p ON p.id = gp.permission_id
   WHERE ug.user_id = u.id AND p.codename = 'mod'`;

export async function getUserById(id: number): Promise<User | undefined> {
  const row = await queryOne<Omit<User, "isMod"> & { has_mod: number }>(
    `SELECT u.*, EXISTS(${MOD_PERMISSION_SQL}) AS has_mod FROM home_user u WHERE u.id = ?`,
    [id],
  );
  if (!row) return undefined;
  const { has_mod, ...user } = row;
  // active superusers have every permission
  return { ...user, isMod: !!user.is_active && (!!user.is_superuser || !!has_mod) };
}

/** Log in by username. Returns the user on success. */
export async function authenticate(username: string, password: string): Promise<User | undefined> {
  const row = await queryOne<{ id: number; password: string; is_active: number }>(
    "SELECT id, password, is_active FROM home_user WHERE username = ?",
    [username],
  );
  if (!row) {
    // run a hash anyway to reduce timing differences
    hashPassword(password);
    return undefined;
  }
  const { ok, needsRehash } = checkPassword(password, row.password);
  if (!ok || !row.is_active) return undefined;
  if (needsRehash) await setPassword(row.id, password);
  return getUserById(row.id);
}

export async function setPassword(userId: number, password: string): Promise<string> {
  const encoded = hashPassword(password);
  await execute("UPDATE home_user SET password = ? WHERE id = ?", [encoded, userId]);
  return encoded;
}

// ------------------------------------------------------------------ sessions

const fingerprint = (passwordHash: string) =>
  crypto.createHmac("sha256", secretKey()).update(`auth-hash:${passwordHash}`).digest("base64url").slice(0, 16);

const sign = (payload: string) =>
  crypto.createHmac("sha256", secretKey()).update(`session:${payload}`).digest("base64url");

const isSecure = () => (process.env.SITE_URL ?? import.meta.env?.SITE_URL ?? "").startsWith("https://");

export async function login(cookies: AstroCookies, user: Pick<User, "id" | "password">): Promise<void> {
  const expires = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
  const payload = `${user.id}.${expires}.${fingerprint(user.password)}`;
  cookies.set(SESSION_COOKIE, `${payload}.${sign(payload)}`, {
    path: "/", httpOnly: true, sameSite: "lax", secure: isSecure(), maxAge: SESSION_MAX_AGE,
  });
  await execute("UPDATE home_user SET last_login = ? WHERE id = ?", [new Date(), user.id]);
}

export function logout(cookies: AstroCookies): void {
  cookies.delete(SESSION_COOKIE, { path: "/" });
}

/** Resolve the logged-in user from the session cookie, if valid. */
export async function getSessionUser(cookies: AstroCookies): Promise<User | null> {
  const raw = cookies.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const [id, expires, fp, sig] = parts;
  const payload = `${id}.${expires}.${fp}`;
  if (!safeEqual(sign(payload), sig) || Number(expires) * 1000 < Date.now()) return null;

  const user = await getUserById(Number(id));
  if (!user || !user.is_active || !safeEqual(fingerprint(user.password), fp)) return null;
  return user;
}

/** Signed value (e.g. for email links). */
export function signValue(value: string): string {
  return `${value}.${sign(value)}`;
}

export async function usersWithModPermission(): Promise<{ id: number; email: string | null }[]> {
  return query(`SELECT u.id, u.email FROM home_user u WHERE u.is_active AND (u.is_superuser OR EXISTS(${MOD_PERMISSION_SQL}))`);
}

// ------------------------------------------------- forms / registration
// Shared by the login, register, profile and password reset pages.

/** Only allow same-site relative redirect targets (`/path`, not `//host`). */
export function safeNext(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

/** `/login?next=<path>` (slashes left unquoted). */
export function loginUrl(url: URL): string {
  const next = encodeURIComponent(url.pathname + url.search).replaceAll("%2F", "/");
  return `/login?next=${next}`;
}

/** A form field's value with surrounding whitespace stripped. */
export const formString = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};

const charLength = (s: string) => [...s].length;
export const maxLengthError = (s: string, max: number) =>
  charLength(s) > max ? `Ensure this value has at most ${max} characters (it has ${charLength(s)}).` : null;

// email validation rules (same as Django's EmailValidator, which accepted the existing emails)
const EMAIL_USER_RE = /^(?:[-!#$%&'*+/=?^_`{}|~0-9A-Z]+(?:\.[-!#$%&'*+/=?^_`{}|~0-9A-Z]+)*|"(?:[\x01-\x08\x0b\x0c\x0e-\x1f!#-\[\]-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])*")$/i;
const EMAIL_DOMAIN_RE = /^(?:(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+)(?:[A-Z0-9-]{2,63})$/i;
const EMAIL_LITERAL_RE = /^\[([A-F0-9:.]+)\]$/i;

export function isValidEmail(value: string): boolean {
  if (!value || !value.includes("@")) return false;
  const at = value.lastIndexOf("@");
  const user = value.slice(0, at), domain = value.slice(at + 1);
  if (!EMAIL_USER_RE.test(user)) return false;
  if (domain === "localhost") return true;
  const domainOk = (d: string) => (EMAIL_DOMAIN_RE.test(d) && !d.endsWith("-")) || (EMAIL_LITERAL_RE.test(d) && isIpLiteral(d.slice(1, -1)));
  if (domainOk(domain)) return true;
  // internationalized domain names
  const ascii = url.domainToASCII(domain);
  return !!ascii && ascii !== domain && domainOk(ascii);
}

const isIpLiteral = (s: string) => net.isIP(s.startsWith("IPv6:") ? s.slice(5) : s) !== 0;

/** Lowercase the domain part of an email. */
export function normalizeEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at === -1 ? email : email.slice(0, at) + "@" + email.slice(at + 1).toLowerCase();
}

export const EMAIL_INVALID = "Enter a valid email address.";
export const PASSWORD_REQUIRED = "You must enter a password";
export const PASSWORD_MIN_LENGTH = "Password must be at least 8 characters";

/** Form-level password checks (required, model max_length). */
export function passwordFormError(password: string): string | null {
  if (!password) return PASSWORD_REQUIRED;
  return maxLengthError(password, 128);
}

/** Model-level password validator, run only when the field had no other errors. */
export const passwordModelError = (password: string) => (charLength(password) < 8 ? PASSWORD_MIN_LENGTH : null);

/** Create a user. Returns the new user id (throws ER_DUP_ENTRY on a race). */
export async function createUser(username: string, email: string | null, password: string): Promise<number> {
  const result = await execute(
    `INSERT INTO home_user (password, last_login, is_superuser, first_name, last_name, is_staff,
                            is_active, date_joined, send_review_email, from_ourumd, username, email)
     VALUES (?, NULL, 0, '', '', 0, 1, ?, 1, 0, ?, ?)`,
    // blank emails are stored as NULL
    [hashPassword(password), new Date(), username, email?.trim() ? normalizeEmail(email) : null],
  );
  return result.insertId;
}
