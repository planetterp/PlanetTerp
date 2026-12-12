// Prefers the Gmail API via a service account with domain-wide delegation
// (EMAIL_SERVICE_ACCOUNT_CREDENTIALS: the service account's JSON key,
// impersonating EMAIL_HOST_USER), falling back to SMTP through Gmail
// (EMAIL_HOST_USER / EMAIL_HOST_PASSWORD). If neither is configured, sending
// is a no-op.
import crypto from "node:crypto";

const env = (name: string) => process.env[name] ?? import.meta.env?.[name] ?? "";

const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const SERVICE_ACCOUNT_FROM = "admin@planetterp.com";

type Recipient = { email: string | null };

/**
 * Send an email (`messageHtml` goes out as both the plaintext and html parts,
 * as before) without blocking: errors are logged, never thrown.
 */
export function sendEmail(user: Recipient, subject: string, messageHtml: string): void {
  sendEmailSync(user, subject, messageHtml).catch((e) => console.error("failed to send email:", e));
}

export async function sendEmailSync(user: Recipient, subject: string, messageHtml: string): Promise<void> {
  if (!user.email) return;
  const credentials = env("EMAIL_SERVICE_ACCOUNT_CREDENTIALS");
  if (credentials) {
    await sendWithServiceAccount(JSON.parse(credentials), user.email, subject, messageHtml);
  } else if (env("EMAIL_HOST_USER")) {
    await sendWithSmtp(user.email, subject, messageHtml);
  }
}

// ---------------------------------------------------------------- SMTP

async function sendWithSmtp(to: string, subject: string, html: string) {
  const { createTransport } = await import("nodemailer");
  // smtp.gmail.com:587 with STARTTLS, from EMAIL_HOST_USER
  const transport = createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    requireTLS: true,
    auth: { user: env("EMAIL_HOST_USER"), pass: env("EMAIL_HOST_PASSWORD") },
  });
  await transport.sendMail({ from: env("EMAIL_HOST_USER"), to, subject, text: html, html });
}

// ------------------------------------------------------- service account

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

let cachedToken: { key: string; token: string; expires: number } | undefined;

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");

async function accessToken(sa: ServiceAccount): Promise<string> {
  const subject = env("EMAIL_HOST_USER");
  const cacheKey = `${sa.client_email}:${subject}`;
  if (cachedToken && cachedToken.key === cacheKey && cachedToken.expires > Date.now() + 60_000) return cachedToken.token;

  const tokenUri = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const iat = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = { iss: sa.client_email, scope: GMAIL_SCOPE, aud: tokenUri, iat, exp: iat + 3600 };
  if (subject) claims.sub = subject;
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(unsigned), sa.private_key);
  const assertion = `${unsigned}.${b64url(signature)}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`gmail token request failed: ${res.status} ${await res.text()}`);
  const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { key: cacheKey, token: access_token, expires: Date.now() + expires_in * 1000 };
  return access_token;
}

const header = (s: string) => s.replace(/[\r\n]+/g, " ");
const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?utf-8?b?${Buffer.from(s).toString("base64")}?=`);
const base64Lines = (s: string) => Buffer.from(s).toString("base64").replace(/.{76}/g, "$&\r\n");

/** multipart/alternative message: plaintext first, html last (preferred). */
function buildMime(to: string, subject: string, html: string): string {
  const boundary = `==============${crypto.randomBytes(12).toString("hex")}==`;
  const part = (type: string) =>
    [`--${boundary}`, `Content-Type: text/${type}; charset="utf-8"`, "MIME-Version: 1.0", "Content-Transfer-Encoding: base64", "", base64Lines(html)].join("\r\n");
  return [
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "MIME-Version: 1.0",
    `to: ${header(to)}`,
    `from: ${SERVICE_ACCOUNT_FROM}`,
    `subject: ${encodeHeader(header(subject))}`,
    "",
    part("plain"),
    part("html"),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

async function sendWithServiceAccount(sa: ServiceAccount, to: string, subject: string, html: string) {
  const token = await accessToken(sa);
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: b64url(buildMime(to, subject, html)) }),
  });
  if (!res.ok) throw new Error(`gmail send failed: ${res.status} ${await res.text()}`);
}
