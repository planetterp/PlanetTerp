// @ts-check
import { defineConfig } from "astro/config";
import node from "@astrojs/node";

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
});
