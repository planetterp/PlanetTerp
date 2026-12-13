// @ts-check
import { defineConfig } from "astro/config";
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
  devToolbar: { enabled: false },
  // the style sheets: in a build, Bootstrap and Font Awesome cut down to what the
  // site uses, and all of them served from /_astro/ under hashed names
  integrations: [trimCss()],
});
