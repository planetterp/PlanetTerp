// Compares response times of two preview sites, through the internet like a
// real visitor (Cloudflare, Apache, then the app).
//
//   node bench.mjs <base url> <head url> [rounds]
//
// For every page, times its first request on each site (base first), then
// [rounds] (default 100) more requests each, timing the full response body.
// Then loads it BROWSER_ROUNDS times (default 3) on each site in headless
// Chrome with an empty cache, like a first visit: everything the page
// downloads, and the browser's own work. Prints Markdown tables with the first
// load, the median of the later requests, and Chrome's medians.
//
// Chrome comes from CHROME, or else the usual places on Linux and macOS.
const [baseUrl, headUrl, roundsArg] = process.argv.slice(2);
if (!baseUrl || !headUrl) {
  console.error("usage: node bench.mjs <base url> <head url> [rounds]");
  process.exit(2);
}
const ROUNDS = Number(roundsArg ?? 100);
const BROWSER_ROUNDS = Number(process.env.BROWSER_ROUNDS ?? 3);

const sites = { base: baseUrl, head: headUrl };

const pages = [
  ["Home", "/"],
  ["Course: CMSC131", "/course/CMSC131"],
  ["Course: ENGL101", "/course/ENGL101"],
  ["Reviews: CMSC131", "/course/CMSC131/reviews"],
  ["Professor: Nelson Padua-Perez", "/professor/padua-perez"],
  ["Search", "/search?query=engl"],
  ["Grades", "/grades"],
  ["Grades: CMSC131", "/grades", { course: "CMSC131" }],
  ["Course difficulty", "/tools/coursedifficulty"],
  ["API", "/api/v1"],
  ["API: courses", "/api/v1/courses"],
  ["API: courses (CMSC)", "/api/v1/courses?department=CMSC"],
  ["API: course CMSC131", "/api/v1/course?name=CMSC131"],
  ["API: course CMSC131 with reviews", "/api/v1/course?name=CMSC131&reviews=true"],
  ["API: course ENGL101 with reviews", "/api/v1/course?name=ENGL101&reviews=true"],
  ["API: professors", "/api/v1/professors"],
  ["API: professors with reviews", "/api/v1/professors?reviews=true"],
  ["API: professor Nelson Padua-Perez", "/api/v1/professor?name=Nelson%20Padua-Perez&"],
  ["API: professor Nelson Padua-Perez with reviews", "/api/v1/professor?name=Nelson%20Padua-Perez&reviews=true"],
  ["API: grades CMSC131", "/api/v1/grades?course=CMSC131"],
  ["API: grades Nelson Padua-Perez", "/api/v1/grades?professor=Nelson%20Padua-Perez"],
  ["API: search", "/api/v1/search?query=engl"],
];

// `form` makes it a form POST; the Origin header must match or the site rejects it
// Cloudflare only adds its Server-Timing header to requests that accept HTML;
// its cfOrigin value is how long it waited on the server (no GitHub-to-Cloudflare network)
async function time(url, form) {
  const headers = { Accept: "text/html" };
  const init = form
    ? { method: "POST", body: new URLSearchParams(form), headers: { ...headers, Origin: new URL(url).origin } }
    : { headers };
  const start = performance.now();
  const res = await fetch(url, { redirect: "manual", ...init });
  await res.arrayBuffer();
  const server = (res.headers.get("server-timing") ?? "").match(/cfOrigin;dur=([\d.]+)/)?.[1];
  return { ms: performance.now() - start, server: server == null ? null : Number(server), status: res.status };
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const fmt = (ms) => (ms < 10 ? ms.toFixed(1) : Math.round(ms).toString());
// Everything a browser downloads from the site for a page: the response, and for
// HTML its stylesheets, scripts, images and icon, plus the fonts those stylesheets
// use and the modules those scripts import (one level: nothing further is followed). Other sites' files (analytics, ads) are left out.
async function pageSize(url, form) {
  const init = form
    ? { method: "POST", body: new URLSearchParams(form), headers: { Origin: new URL(url).origin } }
    : {};
  const res = await fetch(url, { redirect: "manual", ...init });
  const body = Buffer.from(await res.arrayBuffer());
  if (!(res.headers.get("content-type") ?? "").includes("text/html")) return { html: body.length, total: body.length };

  const origin = new URL(url).origin;
  const seen = new Set();
  let total = body.length;

  async function add(ref, base, nested = false) {
    const target = new URL(ref, base);
    if (target.origin !== origin || seen.has(target.href)) return;
    seen.add(target.href);
    const r = await fetch(target);
    const buf = Buffer.from(await r.arrayBuffer());
    total += buf.length;
    if (nested) return;
    const type = r.headers.get("content-type") ?? "";
    const text = buf.toString();
    if (type.includes("css")) {
      // browsers only download the woff2 version of a font
      const fonts = [...text.matchAll(/url\(\s*["']?([^"')]+\.woff2)(?:[?#][^"')]*)?["']?\s*\)/g)].map((m) => m[1]);
      await Promise.all(fonts.map((f) => add(f, target, true)));
    } else if (type.includes("javascript")) {
      const imports = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+|\/[^"']+)["']/g)].map((m) => m[1]);
      await Promise.all(imports.map((i) => add(i, target, true)));
    }
  }
  const html = body.toString();
  const refs = [
    ...[...html.matchAll(/<link\b[^>]*>/g)]
      .filter((m) => /rel="(stylesheet|icon|shortcut icon|modulepreload)"/.test(m[0]))
      .map((m) => m[0].match(/href="([^"]+)"/)?.[1]),
    ...[...html.matchAll(/<(?:script|img)\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]),
  ].filter(Boolean);
  await Promise.all(refs.map((ref) => add(ref.replaceAll("&amp;", "&"), url)));
  return { html: body.length, total };
}

const fmtSize = (bytes) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`);

// ---------------------------------------------------------------------------
// Headless Chrome, started once and driven over the DevTools protocol

const { spawn } = await import("node:child_process");
const { existsSync, mkdtempSync, rmSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chromePath = [
  process.env.CHROME,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p) => p && existsSync(p));

async function startChrome() {
  const profile = mkdtempSync(join(tmpdir(), "bench-chrome-"));
  const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,800", "--no-first-run", "about:blank"];
  // GitHub's Ubuntu runners don't allow Chrome's sandbox
  if (process.platform === "linux") args.unshift("--no-sandbox");
  const proc = spawn(chromePath, args, { stdio: ["ignore", "ignore", "pipe"] });
  // Chrome prints the address it's listening on
  const wsUrl = await new Promise((resolve, reject) => {
    let err = "";
    proc.stderr.on("data", (d) => {
      err += d;
      const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    proc.on("exit", () => reject(new Error(`Chrome exited: ${err.slice(0, 500)}`)));
  });
  const port = new URL(wsUrl).port;
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
  const sock = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => ((sock.onopen = r), (sock.onerror = j)));
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  sock.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id != null) pending.get(d.id)?.(d), pending.delete(d.id);
    else listeners.get(d.method)?.(d.params);
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
  await send("Page.enable");
  await send("Network.enable");
  // no cache: every load downloads everything, like a first visit
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  // largest contentful paint, as the page reports it
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: "window.__lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });",
  });

  // load(url): open the page; its LCP, load time and bytes downloaded
  async function load(url) {
    await send("Network.clearBrowserCache");
    const loaded = new Promise((r) => listeners.set("Page.loadEventFired", r));
    const nav = await send("Page.navigate", { url });
    if (nav.result?.errorText) return null;
    const timedOut = await Promise.race([loaded.then(() => false), sleep(30000).then(() => true)]);
    if (timedOut) return null;
    // let LCP settle after the load event
    await sleep(500);
    const r = await send("Runtime.evaluate", {
      returnByValue: true,
      expression: `JSON.stringify((() => {
        const n = performance.getEntriesByType("navigation")[0];
        const bytes = performance.getEntriesByType("resource").reduce((sum, e) => sum + e.transferSize, n.transferSize);
        return { status: n.responseStatus, lcp: window.__lcp || null, load: n.loadEventEnd, bytes };
      })())`,
    });
    return JSON.parse(r.result?.result?.value ?? "null");
  }
  // remove the profile once Chrome has exited, as it writes there until then
  const stop = async () => {
    sock.close();
    const exited = new Promise((r) => proc.once("exit", r));
    proc.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  return { load, stop };
}
const chrome = chromePath && BROWSER_ROUNDS > 0 ? await startChrome() : null;
if (!chrome) console.error("No Chrome found (set CHROME): skipping the browser measurements");
const median = (list) => (list.length ? percentile([...list].sort((a, b) => a - b), 50) : null);

const rows = [];
for (const [label, path, form] of pages) {
  const first = {};
  const samples = { base: [], head: [] };
  const serverSamples = { base: [], head: [] };
  const statuses = { base: new Set(), head: new Set() };
  const sizes = {};
  async function request(site) {
    try {
      const { ms, server, status } = await time(sites[site] + path, form);
      statuses[site].add(status);
      return { ms, server };
    } catch {
      statuses[site].add("error");
      return null;
    }
  }
  // the page's first request, before anything else has requested it
  for (const site of ["base", "head"]) first[site] = (await request(site))?.ms ?? null;
  for (const site of ["base", "head"]) sizes[site] = await pageSize(sites[site] + path, form).catch(() => ({ html: 0, total: 0 }));
  for (let i = 0; i < ROUNDS; i++) {
    for (const site of ["base", "head"]) {
      const r = await request(site);
      if (r) samples[site].push(r.ms);
      if (r?.server != null) serverSamples[site].push(r.server);
    }
  }
  // in Chrome, alternating sites so both see the same network; not for a form
  // POST, which a page load can't send
  const loads = { base: [], head: [] };
  for (let i = 0; chrome && !form && i < BROWSER_ROUNDS; i++) {
    for (const site of ["base", "head"]) {
      const r = await chrome.load(sites[site] + path).catch(() => null);
      if (r && r.status === 200) loads[site].push(r);
    }
  }
  const stats = {};
  for (const site of ["base", "head"]) {
    const sorted = samples[site].sort((a, b) => a - b);
    const bad = [...statuses[site]].filter((s) => s !== 200);
    const server = serverSamples[site].sort((a, b) => a - b);
    const l = loads[site];
    const browser = l.length
      ? { lcp: median(l.map((x) => x.lcp).filter((x) => x != null)), load: median(l.map((x) => x.load)), bytes: median(l.map((x) => x.bytes)), count: l.length }
      : null;
    stats[site] = { first: first[site], median: percentile(sorted, 50), server: server.length ? percentile(server, 50) : null, bad, size: sizes[site], browser };
  }
  rows.push({ label, path, form, ...stats });
}

// "0%" when equal, "+<1%"/"-<1%" when the change rounds to zero
const change = (before, after) => {
  if (!before) return "";
  const pct = ((after - before) / before) * 100;
  if (pct.toFixed(0) === "0" || pct.toFixed(0) === "-0") return after === before ? "0%" : `${after > before ? "+" : "-"}<1%`;
  return `${after > before ? "+" : ""}${pct.toFixed(0)}%`;
};

// empty when Cloudflare didn't send its timing (e.g. not run through Cloudflare)
const serverCells = (before, after) =>
  before == null || after == null ? " | | " : `${fmt(before)} ms | ${fmt(after)} ms | ${change(before, after)}`;

const lines = [
  "| Page | Base total | PR total | Total change | Base HTML | PR HTML | HTML change | Base first load | PR first load | First load change | Base later median | PR later median | Later change | Base server | PR server | Server change |",
  "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
];
for (const { label, path, base, head } of rows) {
  const page = label;
  if (base.bad.length || head.bad.length || base.first == null || head.first == null || base.median == null || head.median == null) {
    const note = (s) => (s.bad.length ? `status ${s.bad.join(", ")}` : "ok");
    lines.push(`| ${page} | | | | | | | ${note(base)} | ${note(head)} | | | | | | | |`);
    continue;
  }
  lines.push(`| ${page} | ${fmtSize(base.size.total)} | ${fmtSize(head.size.total)} | ${change(base.size.total, head.size.total)} | ${fmtSize(base.size.html)} | ${fmtSize(head.size.html)} | ${change(base.size.html, head.size.html)} | ${fmt(base.first)} ms | ${fmt(head.first)} ms | ${change(base.first, head.first)} | ${fmt(base.median)} ms | ${fmt(head.median)} ms | ${change(base.median, head.median)} | ${serverCells(base.server, head.server)} |`);
}
console.log(lines.join("\n"));

// Chrome's medians: what the page downloaded, LCP, and the load event (sizes
// first, as in the table above)
if (chrome) {
  await chrome.stop();
  const ms = (n) => (n == null ? "" : `${fmt(n)} ms`);
  const browserLines = [
    "",
    "| Page | Base downloaded | PR downloaded | Downloaded change | Base LCP | PR LCP | LCP change | Base load | PR load | Load change |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const { label, form, base, head } of rows) {
    const b = base.browser, h = head.browser;
    if (form) {
      browserLines.push(`| ${label} | form POST, not loaded | | | | | | | | |`);
      continue;
    }
    if (!b || !h) {
      browserLines.push(`| ${label} | ${b ? "" : "failed"} | ${h ? "" : "failed"} | | | | | | | |`);
      continue;
    }
    browserLines.push(`| ${label} | ${fmtSize(b.bytes)} | ${fmtSize(h.bytes)} | ${change(b.bytes, h.bytes)} | ${ms(b.lcp)} | ${ms(h.lcp)} | ${b.lcp != null && h.lcp != null ? change(b.lcp, h.lcp) : ""} | ${ms(b.load)} | ${ms(h.load)} | ${change(b.load, h.load)} |`);
  }
  console.log(browserLines.join("\n"));
}

// changes past each measure's threshold: a percentage, and for times also 5 ms
const increases = [];
const decreases = [];
for (const { label, base, head } of rows) {
  if (base.bad.length || head.bad.length) continue;
  const measures = [
    // name, base, PR, format, minimum % change, minimum absolute change
    ["Total size", base.size?.total, head.size?.total, fmtSize, 5, 0],
    ["HTML size", base.size?.html, head.size?.html, fmtSize, 5, 0],
    ["First load", base.first, head.first, (n) => `${fmt(n)} ms`, 10, 5],
    ["Later median", base.median, head.median, (n) => `${fmt(n)} ms`, 10, 5],
    ["Server", base.server, head.server, (n) => `${fmt(n)} ms`, 5, 5],
    ["Browser downloaded", base.browser?.bytes, head.browser?.bytes, fmtSize, 5, 0],
    ["Browser LCP", base.browser?.lcp, head.browser?.lcp, (n) => `${fmt(n)} ms`, 10, 5],
    ["Browser load", base.browser?.load, head.browser?.load, (n) => `${fmt(n)} ms`, 10, 5],
  ];
  for (const [name, before, after, show, minPct, minAbs] of measures) {
    if (!before || after == null) continue;
    if (Math.abs(after - before) <= minAbs || (Math.abs(after - before) / before) * 100 <= minPct) continue;
    (after > before ? increases : decreases).push(`| ${label} | ${name} | ${show(before)} | ${show(after)} | ${change(before, after)} |`);
  }
}
const changes = (title, list) => {
  console.log(`\n${title}:\n`);
  console.log(list.length ? ["| Page | Measure | Base | PR | Change |", "| --- | --- | ---: | ---: | ---: |", ...list].join("\n") : "None");
};
const rules = "sizes: more than 5%; first load, later median, browser LCP and load: more than 10% and 5 ms; server: more than 5% and 5 ms";
changes(`Increases (${rules})`, increases);
changes(`Decreases (${rules})`, decreases);
console.log(`\nLater requests per page per site: ${ROUNDS}`);
if (chrome) console.log(`\nBrowser loads per page per site: ${BROWSER_ROUNDS}`);
