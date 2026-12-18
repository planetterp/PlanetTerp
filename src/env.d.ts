/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    user: import("./lib/auth").SessionUser | null;
    colorScheme: "light" | "dark";
  }
}

// integrations/trim-css.mjs: the style sheets' addresses
declare module "virtual:site-css" {
  const hrefs: { bootstrap: string; fontawesome: string; stylesheet: string; darktheme: string };
  export default hrefs;
}
