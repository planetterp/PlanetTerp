// @ts-check
import { defineConfig, envField } from "astro/config";
import node from "@astrojs/node";
import trimCss from "./integrations/trim-css.mjs";

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  // URLs have no trailing slash (e.g. /course/CMSC131)
  trailingSlash: "never",
  build: { format: "file" },
  // reject cross-origin form POSTs (CSRF protection)
  security: {
    checkOrigin: true,
    // Behind Cloudflare + Apache, trust X-Forwarded-Host/-Proto for these hosts
    // so request URLs (and the origin check) see https://<host>.
    allowedDomains: [
      { hostname: "planetterp.com", protocol: "https" },
      { hostname: "*.planetterp.com", protocol: "https" },
    ],
  },
  // The environment variables, read and checked when the server starts:
  // import them from "astro:env/server". All are "secret", the only kind
  // read at runtime rather than fixed in the build, because the deploy sets
  // them after building (a preview site has its own SITE_URL and ANALYTICS).
  env: {
    schema: {
      DB_HOST: envField.string({ context: "server", access: "secret", default: "127.0.0.1" }),
      DB_PORT: envField.number({ context: "server", access: "secret", int: true, default: 3306 }),
      DB_NAME: envField.string({ context: "server", access: "secret", default: "planetterp" }),
      DB_USER: envField.string({ context: "server", access: "secret", default: "root" }),
      DB_PASSWORD: envField.string({ context: "server", access: "secret", default: "" }),
      // signs session cookies
      SECRET_KEY: envField.string({ context: "server", access: "secret", min: 32 }),
      // e.g. https://planetterp.com, for links in emails and the sitemap
      SITE_URL: envField.string({ context: "server", access: "secret", url: true, optional: true }),
      ADS_ENABLED: envField.boolean({ context: "server", access: "secret", default: false }),
      // Google Analytics; test sites turn it off
      ANALYTICS: envField.boolean({ context: "server", access: "secret", default: true }),
      // Discord webhooks for moderators: a review's help request, and the
      // pending queue every WEBHOOK_FREQUENCY reviews
      WEBHOOK_URL_HELP: envField.string({ context: "server", access: "secret", url: true, optional: true }),
      WEBHOOK_URL_UPDATE: envField.string({ context: "server", access: "secret", url: true, optional: true }),
      WEBHOOK_FREQUENCY: envField.number({ context: "server", access: "secret", int: true, gt: 0, default: 20 }),
      // email: a Gmail service account's JSON key (one line), else SMTP
      EMAIL_HOST_USER: envField.string({ context: "server", access: "secret", default: "" }),
      EMAIL_HOST_PASSWORD: envField.string({ context: "server", access: "secret", default: "" }),
      EMAIL_SERVICE_ACCOUNT_CREDENTIALS: envField.string({ context: "server", access: "secret", default: "" }),
    },
  },
  devToolbar: { enabled: false },
  // the style sheets: in a build, Bootstrap and Font Awesome cut down to what the
  // site uses, and all of them served from /_astro/ under hashed names
  integrations: [trimCss()],
});
