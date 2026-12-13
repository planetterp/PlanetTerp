// The site's style sheets, as a virtual module the layout links them from:
//   import css from "virtual:site-css"; ... <link rel="stylesheet" href={css.bootstrap} />
//
// `astro dev` serves the files in public/static as they are. `astro build`
// cuts Bootstrap's and Font Awesome's CSS down to the rules the site uses, and
// emits every sheet to /_astro/ under a name with its content's hash, like
// Astro's own assets: those are served with a year's cache, and a changed file
// gets a new name.
//
// Class names are found by scanning the site's source (templates, scripts and
// styles) with its comments removed, so a word in a comment ("makes it modal")
// doesn't keep a rule. So write class names in full: one built from pieces
// (`bs-tooltip-${placement}`) is invisible to the scan, and its rules would go.
//
// Font Awesome's fonts are cut down to the icons left, and embedded in its CSS
// as woff2, so the page needs no separate font files.
import { createHash } from "node:crypto";
import { glob, mkdir, readFile, readdir, rename } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PurgeCSS } from "purgecss";
import subsetFont from "subset-font";

const ID = "virtual:site-css";
const RESOLVED = `\0${ID}`;
const FONT_AWESOME = "static/fontawesome-5.15.3";
// served path in dev, by name
const SHEETS = {
  bootstrap: "/static/css/bootstrap.min.css",
  fontawesome: `/${FONT_AWESOME}/css/all.min.css`,
  stylesheet: "/static/css/stylesheet.css",
  darktheme: "/static/css/darktheme.css",
};

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const read = (served) => readFile(`public${served}`, "utf8");

// The source's text without its comments: /* */ blocks, {/* */} in templates,
// <!-- -->, and // to the end of a line (only after a space or a line's start,
// so "https://" in a string stays).
async function sourceWithoutComments() {
  const texts = [];
  for await (const file of glob("src/**/*.{astro,ts,js,css}")) {
    const text = await readFile(file, "utf8");
    texts.push(text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1"));
  }
  return texts.join("\n");
}

async function trimmedSheets(logger) {
  const content = [{ raw: await sourceWithoutComments(), extension: "html" }];

  const bootstrapFull = await read(SHEETS.bootstrap);
  const [bootstrap] = await new PurgeCSS().purge({
    css: [{ raw: bootstrapFull }],
    content,
  });
  logger.info(`bootstrap: ${kb(bootstrapFull.length)} -> ${kb(bootstrap.css.length)}`);

  // Font Awesome: keep the icon rules used, and the fonts those icons need
  const fontAwesomeFull = await read(SHEETS.fontawesome);
  const [fontAwesome] = await new PurgeCSS().purge({ css: [{ raw: fontAwesomeFull }], content, fontFace: true });
  let css = fontAwesome.css;
  const glyphs = [...css.matchAll(/content:\s*"\\([0-9a-f]+)"/g)].map(([, hex]) => String.fromCodePoint(parseInt(hex, 16))).join("");
  let fontBytes = 0;
  for (const face of css.match(/@font-face\s*{[^}]*}/g) ?? []) {
    const file = face.match(/url\(\.\.\/webfonts\/([\w-]+)\.woff2\)/)[1];
    const font = await subsetFont(await readFile(`public/${FONT_AWESOME}/webfonts/${file}.woff2`), glyphs, { targetFormat: "woff2" });
    fontBytes += font.length;
    const embedded = face
      .replace(/src:[^;}]*;?/g, "")
      .replace(/;?\s*}$/, `;src:url(data:font/woff2;base64,${font.toString("base64")}) format("woff2")}`);
    css = css.replace(face, embedded);
  }
  logger.info(`fontawesome: ${kb(fontAwesomeFull.length)} -> ${kb(css.length)}, with ${[...glyphs].length} icons embedded (${kb(fontBytes)} of font)`);

  // the site's own sheets, as they are
  return {
    bootstrap: bootstrap.css,
    fontawesome: css,
    stylesheet: await read(SHEETS.stylesheet),
    darktheme: await read(SHEETS.darktheme),
  };
}

function siteCssPlugin(logger) {
  let build = false;
  return {
    name: "site-css",
    configResolved(config) {
      build = config.command === "build";
    },
    resolveId(id) {
      return id === ID ? RESOLVED : null;
    },
    async load(id) {
      if (id !== RESOLVED) return null;
      if (!build) return `export default ${JSON.stringify(SHEETS)};`;
      // only the server build renders pages, so the files land in the server's
      // output; astro:build:done moves them to the client's
      const hrefs = {};
      for (const [name, source] of Object.entries(await trimmedSheets(logger))) {
        const hash = createHash("sha256").update(source).digest("base64url").slice(0, 8);
        const fileName = `_astro/${name}.${hash}.css`;
        this.emitFile({ type: "asset", fileName, source });
        hrefs[name] = `/${fileName}`;
      }
      return `export default ${JSON.stringify(hrefs)};`;
    },
  };
}

export default function trimCss() {
  let server, client;
  return {
    name: "trim-css",
    hooks: {
      "astro:config:setup": ({ updateConfig, logger }) => {
        updateConfig({ vite: { plugins: [siteCssPlugin(logger)] } });
      },
      "astro:config:done": ({ config }) => {
        server = fileURLToPath(new URL("_astro/", config.build.server));
        client = fileURLToPath(new URL("_astro/", config.build.client));
      },
      // the sheets emitted by the server build, to where they're served from
      "astro:build:done": async () => {
        await mkdir(client, { recursive: true });
        for (const file of await readdir(server).catch(() => [])) {
          if (file.endsWith(".css")) await rename(`${server}${file}`, `${client}${file}`);
        }
      },
    },
  };
}
