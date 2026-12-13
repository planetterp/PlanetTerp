// The tables on the tools pages (src/components/DataTable.astro): searching,
// sorting and paging, and their markup. The server renders a table with these,
// and so does the page's script once JavaScript runs, so both always agree.
// A table keeps its state in the address, in its own parameters, so two
// tables on a page don't clash: the search in `<name>`, then
// `<name>_sort=<column key>`, `<name>_dir=desc`, `<name>_page` and
// `<name>_len`. The markup and classes are DataTables' (Bootstrap 4).

/** A cell: a value, or a link. */
export type TableCell = string | number | null | { text: string; href: string; newTab?: boolean };
/** `key` names the column in `<name>_sort=` */
export type Column = { key: string; label: string; id?: string; numeric?: boolean };
export type TableConfig = { name: string; columns: Column[]; lengthMenu?: number[]; emptyText: string };
type State = { search: string; sort: number; ascending: boolean; page: number; length: number };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const cellText = (cell: TableCell) => (cell == null ? "" : typeof cell === "object" ? cell.text : String(cell));
/** what a cell shows: numbers with commas (12,345); sorting uses cellText */
const cellDisplay = (cell: TableCell) => (typeof cell === "number" ? cell.toLocaleString("en-US") : cellText(cell));
export const tableId = (name: string) => `${name}-table`;
/** The address parameter for one part of a table's state. */
export const tableParam = (name: string, key: string) => (key === "q" ? name : `${name}_${key}`);

function readState(params: URLSearchParams, { name, columns, lengthMenu }: TableConfig): State {
  const param = (key: string) => params.get(tableParam(name, key));
  const length = Number(param("len"));
  const sort = columns.findIndex((c) => c.key === param("sort"));
  return {
    search: param("q")?.trim() ?? "",
    sort: Math.max(sort, 0),
    ascending: param("dir") !== "desc",
    page: Math.max((Number(param("page")) || 1) - 1, 0),
    length: lengthMenu?.includes(length) ? length : (lengthMenu?.[0] ?? 10),
  };
}

/** `url` with some of the table's parameters changed (null removes one), pointing at the table. */
export function tableHref(url: URL, name: string, changes: Record<string, string | number | null>) {
  const params = new URLSearchParams(url.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") params.delete(tableParam(name, key));
    else params.set(tableParam(name, key), String(value));
  }
  const query = params.toString();
  return `${url.pathname}${query ? `?${query}` : ""}#${tableId(name)}_wrapper`;
}

/** The parts of the table the state decides, as HTML, for the page at `url`. */
export function renderTable(rows: TableCell[][], config: TableConfig, url: URL) {
  const { name, columns, lengthMenu, emptyText } = config;
  const state = readState(url.searchParams, config);
  const href = (changes: Record<string, string | number | null>) => esc(tableHref(url, name, changes));

  // every word must appear somewhere in the row, like DataTables' search
  const words = state.search.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = words.length
    ? rows.filter((row) => {
        // both forms of a number, so "12345" and "12,345" find it
        const haystack = row.map((c) => `${cellText(c)}  ${cellDisplay(c)}`).join("  ").toLowerCase();
        return words.every((w) => haystack.includes(w));
      })
    : rows;
  const numeric = columns[state.sort]?.numeric ?? false;
  const sortValue = (cell: TableCell) => {
    const t = cellText(cell);
    if (!numeric) return t.toLowerCase();
    return t === "" || Number.isNaN(Number(t)) ? -Infinity : Number(t);
  };
  const sorted = [...matching].sort((a, b) => {
    const x = sortValue(a[state.sort]);
    const y = sortValue(b[state.sort]);
    return (x < y ? -1 : x > y ? 1 : 0) * (state.ascending ? 1 : -1);
  });

  const all = state.length === -1;
  const pages = all ? 1 : Math.max(1, Math.ceil(sorted.length / state.length));
  const page = Math.min(state.page, pages - 1);
  const visible = all ? sorted : sorted.slice(page * state.length, (page + 1) * state.length);
  const defaultLength = lengthMenu?.[0] ?? 10;

  const length = lengthMenu
    ? `<div class="dataTables_length" id="${name}-table_length">Show <span class="btn-group btn-group-sm" role="group" aria-label="Rows per page">${lengthMenu
        .map((n) => `<a class="btn btn-outline-secondary${n === state.length ? " active" : ""}" href="${href({ len: n === defaultLength ? null : n, page: null })}"${n === state.length ? ' aria-current="true"' : ""}>${n === -1 ? "All" : n}</a>`)
        .join("")}</span> entries</div>`
    : "";

  // clicking the sorted column flips it; another column sorts ascending
  const thead = `<tr>${columns
    .map((col, i) => {
      const active = i === state.sort;
      const cls = active ? (state.ascending ? "sorting_asc" : "sorting_desc") : "sorting";
      const aria = active ? ` aria-sort="${state.ascending ? "ascending" : "descending"}"` : "";
      return `<th${col.id ? ` id="${col.id}"` : ""} class="${cls}"${aria}><a href="${href({ sort: i === 0 ? null : col.key, dir: active && state.ascending ? "desc" : null, page: null })}">${esc(col.label)}</a></th>`;
    })
    .join("")}</tr>`;

  const td = (cell: TableCell) =>
    cell != null && typeof cell === "object"
      ? `<td><a href="${esc(cell.href)}"${cell.newTab ? ' target="_blank"' : ""}>${esc(cell.text)}</a></td>`
      : `<td>${esc(cellDisplay(cell))}</td>`;
  const tbody = visible.length
    ? visible.map((row, r) => `<tr class="${r % 2 ? "even" : "odd"}">${row.map(td).join("")}</tr>`).join("")
    : `<tr class="odd"><td colspan="${columns.length}" class="dataTables_empty">${esc(rows.length ? "No matching records found" : emptyText)}</td></tr>`;

  // DataTables' "simple_numbers" paging: at most 7 buttons, with … for gaps
  const numbers: (number | null)[] = [];
  const range = (from: number, to: number) => { for (let i = from; i < to; i++) numbers.push(i); };
  if (pages <= 7) range(0, pages);
  else if (page <= 3) { range(0, 5); numbers.push(null, pages - 1); }
  else if (page >= pages - 4) { numbers.push(0, null); range(pages - 5, pages); }
  else { numbers.push(0, null); range(page - 1, page + 2); numbers.push(null, pages - 1); }
  const item = (label: string, target: number | null, cls = "") =>
    target === null
      ? `<li class="paginate_button page-item disabled${cls}"><span class="page-link">${label}</span></li>`
      : `<li class="paginate_button page-item${cls}${target === page && label !== "Previous" && label !== "Next" ? " active" : ""}"><a class="page-link" href="${href({ page: target === 0 ? null : target + 1 })}"${target === page ? ' aria-current="page"' : ""}>${label}</a></li>`;
  const paginate = pages > 1
    ? `<div class="col-sm-12 col-md-5"></div><div class="col-sm-12 col-md-7"><div class="dataTables_paginate paging_simple_numbers" id="${name}-table_paginate"><ul class="pagination">${[
        item("Previous", page === 0 ? null : page - 1, " previous"),
        ...numbers.map((n) => (n === null ? item("…", null) : item(String(n + 1), n))),
        item("Next", page >= pages - 1 ? null : page + 1, " next"),
      ].join("")}</ul></div></div>`
    : "";

  return { search: state.search, length, thead, tbody, paginate };
}
