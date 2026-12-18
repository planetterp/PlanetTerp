import { SITE_URL } from "astro:env/server";

/** The site's address for links that leave the page, like those in emails:
 * SITE_URL, else the request's origin; with no trailing slash. */
export const siteOrigin = (requestUrl: URL) => (SITE_URL ?? requestUrl.origin).replace(/\/$/, "");
