// User account queries for registration, the profile and password resets.
// Signing in and sessions are in auth.ts.
import { execute, query, queryOne, transaction } from "./db";

/** A user's id and username, e.g. to head their reviews. */
export const getUsername = (id: number) =>
  queryOne<{ id: number; username: string }>("SELECT id, username FROM home_user WHERE id = ?", [id]);

export const usernameTaken = async (username: string) =>
  !!(await queryOne("SELECT 1 FROM home_user WHERE username = ?", [username]));

/** Whether a user, other than `exceptUserId` if given, has this (normalized) email. */
export const emailTaken = async (email: string, exceptUserId?: number) =>
  !!(await (exceptUserId === undefined
    ? queryOne("SELECT 1 FROM home_user WHERE email = ?", [email])
    : queryOne("SELECT 1 FROM home_user WHERE email = ? AND id <> ?", [email, exceptUserId])));

/** Throws ER_DUP_ENTRY if another user took the email first. */
export const setEmail = (userId: number, email: string) =>
  execute("UPDATE home_user SET email = ? WHERE id = ?", [email, userId]);

export const setSendReviewEmail = (userId: number, send: boolean) =>
  execute("UPDATE home_user SET send_review_email = ? WHERE id = ?", [send ? 1 : 0, userId]);

/** Up to two users with this email: enough to tell none, one and several apart. */
export const usersWithEmail = (email: string) =>
  query<{ id: number; username: string; email: string }>(
    "SELECT id, username, email FROM home_user WHERE email = ? ORDER BY id LIMIT 2",
    [email],
  );

// ------------------------------------------------------------ reset codes

/** Give a user a new password reset code, ending any other they had. */
export async function replaceResetCode(userId: number, code: string, expiresAt: Date): Promise<void> {
  await transaction(async (conn) => {
    await execute("UPDATE home_reset_code SET invalid = 1 WHERE user_id = ?", [userId], conn);
    await execute(
      "INSERT INTO home_reset_code (user_id, reset_code, expires_at, invalid) VALUES (?, ?, ?, 0)",
      [userId, code, expiresAt],
      conn,
    );
  });
}

/** A reset code that is still usable: not used and not expired. */
export const findResetCode = (code: string) =>
  queryOne<{ id: number; user_id: number }>(
    "SELECT id, user_id FROM home_reset_code WHERE reset_code = ? AND NOT invalid AND expires_at > ? ORDER BY id DESC LIMIT 1",
    [code, new Date()],
  );

export const invalidateResetCode = (id: number) => execute("UPDATE home_reset_code SET invalid = 1 WHERE id = ?", [id]);
