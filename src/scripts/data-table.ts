// A small replacement for the jQuery DataTables (1.10, Bootstrap 4 styling)
// features the tools pages used: click-to-sort columns, a text filter,
// page-length selection, and paging. It renders the same markup and classes
// DataTables did, so /static/css/datatables.min.css styles it the same way.
// Cells are HTML strings (course links from src/lib/tools.ts) and are
// rendered as HTML.

type Cell = string | number | null;
type Row = Cell[];

export type DataTableOptions = {
  pageLength?: number;
  /** show a "Show N entries" select with these lengths (-1 = all) */
  lengthMenu?: number[];
  emptyText?: string;
};

const stripHtml = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div.textContent ?? "";
};

const NUMERIC = /^-?\d+(\.\d+)?$/;

function injectStyle() {
  if (document.querySelector('link[href="/static/css/datatables.min.css"]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/static/css/datatables.min.css";
  document.head.append(link);
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};

export class DataTable {
  private table: HTMLTableElement;
  private id: string;
  private tbody: HTMLTableSectionElement;
  private headers: HTMLTableCellElement[];
  private rows: { cells: Row; text: string[]; search: string }[] = [];
  private numeric: boolean[] = [];
  private filtered: number[] = [];
  private sortColumn = 0;
  private sortAsc = true;
  private page = 0;
  private pageLength: number;
  private searchTerm = "";
  private loaded = false;
  private pagination: HTMLUListElement;
  private emptyText: string;

  constructor(table: HTMLTableElement, options: DataTableOptions = {}) {
    injectStyle();
    this.table = table;
    this.id = table.id;
    this.pageLength = options.pageLength ?? 10;
    this.emptyText = options.emptyText ?? "No data available in table";
    this.tbody = table.tBodies[0] ?? table.createTBody();
    this.headers = [...table.tHead!.rows[0].cells];
    const id = this.id;

    // dom: "<'row'<'col-sm-12 col-md-6'f>[<'col-sm-12 col-md-6'l>]><'row'<'col-sm-12'tr>><'row'<'col-sm-12 col-md-5'i><'col-sm-12 col-md-7'p>>"
    const wrapper = el("div", { id: `${id}_wrapper`, class: "dataTables_wrapper dt-bootstrap4 no-footer" });
    table.before(wrapper);

    const searchInput = el("input", { type: "search", class: "form-control form-control-sm", placeholder: "", "aria-controls": id });
    searchInput.addEventListener("input", () => {
      if (searchInput.value === this.searchTerm) return;
      this.searchTerm = searchInput.value;
      this.page = 0;
      this.applyFilter();
      this.render();
    });
    const top = el("div", { class: "row" },
      el("div", { class: "col-sm-12 col-md-6" },
        el("div", { id: `${id}_filter`, class: "dataTables_filter" }, el("label", {}, "Search:", searchInput)),
      ),
    );

    if (options.lengthMenu) {
      const select = el("select", { name: `${id}_length`, "aria-controls": id, class: "custom-select custom-select-sm form-control form-control-sm" });
      for (const n of options.lengthMenu) {
        select.add(new Option(n === -1 ? "All" : String(n), String(n), false, n === this.pageLength));
      }
      select.addEventListener("change", () => {
        this.pageLength = Number(select.value);
        this.page = 0;
        this.render();
      });
      top.append(
        el("div", { class: "col-sm-12 col-md-6" },
          el("div", { class: "dataTables_length", id: `${id}_length` }, el("label", {}, "Show ", select, " entries")),
        ),
      );
    }

    const tableCol = el("div", { class: "col-sm-12" });
    this.pagination = el("ul", { class: "pagination" });
    wrapper.append(
      top,
      el("div", { class: "row" }, tableCol),
      el("div", { class: "row" },
        el("div", { class: "col-sm-12 col-md-5" }),
        el("div", { class: "col-sm-12 col-md-7" },
          el("div", { class: "dataTables_paginate paging_simple_numbers", id: `${id}_paginate` }, this.pagination),
        ),
      ),
    );
    tableCol.append(table);
    table.classList.add("dataTable", "no-footer");
    table.setAttribute("role", "grid");
    table.tHead!.rows[0].setAttribute("role", "row");

    this.headers.forEach((th, i) => {
      th.classList.add("sorting");
      Object.entries({ tabindex: "0", "aria-controls": id, rowspan: "1", colspan: "1" }).forEach(([k, v]) => th.setAttribute(k, v));
      const sortBy = () => {
        if (this.sortColumn === i) this.sortAsc = !this.sortAsc;
        else {
          this.sortColumn = i;
          this.sortAsc = true;
        }
        this.sort();
        this.applyFilter();
        this.render();
      };
      th.addEventListener("click", sortBy);
      th.addEventListener("keypress", (e) => {
        if (e.key === "Enter") sortBy();
      });
      th.addEventListener("mousedown", (e) => {
        if (e.shiftKey) e.preventDefault();
      });
    });

    this.render();
    this.fixColumnWidths();
  }

  /** DataTables' autoWidth: freeze the header widths it has on initialisation. */
  private fixColumnWidths(): void {
    const widths = this.headers.map((th) => {
      const style = getComputedStyle(th);
      const extra = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]
        .reduce((sum, p) => sum + parseFloat(style[p as any] || "0"), 0);
      return th.getBoundingClientRect().width - extra;
    });
    const total = this.headers.reduce((sum, th) => sum + Math.ceil(th.getBoundingClientRect().width), 0);
    this.headers.forEach((th, i) => {
      th.style.width = `${Math.round(widths[i])}px`;
    });
    this.table.style.width = `${total}px`;
  }

  setData(data: Row[]): void {
    this.loaded = true;
    this.rows = data.map((cells) => {
      const text = cells.map((c) => (c == null ? "" : stripHtml(String(c))));
      return { cells, text, search: text.join("  ").toLowerCase() };
    });
    // a column sorts numerically if every non-empty value in it is a number
    this.numeric = this.headers.map((_, i) =>
      this.rows.every((r) => r.text[i] === "" || NUMERIC.test(r.text[i].trim())),
    );
    this.page = 0;
    this.sort();
    this.applyFilter();
    this.render();
  }

  private sort(): void {
    const i = this.sortColumn;
    const dir = this.sortAsc ? 1 : -1;
    const numeric = this.numeric[i];
    this.rows.sort((a, b) => {
      if (numeric) return (Number(a.text[i] || -Infinity) - Number(b.text[i] || -Infinity)) * dir;
      const x = a.text[i].toLowerCase();
      const y = b.text[i].toLowerCase();
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
  }

  private applyFilter(): void {
    // every whitespace-separated word must appear somewhere in the row (DataTables "smart" search)
    const words = this.searchTerm.toLowerCase().split(/\s+/).filter(Boolean);
    this.filtered = [];
    this.rows.forEach((r, i) => {
      if (words.every((w) => r.search.includes(w))) this.filtered.push(i);
    });
  }

  private render(): void {
    this.headers.forEach((th, i) => {
      const sorted = i === this.sortColumn;
      const next = sorted && this.sortAsc ? "descending" : "ascending";
      th.className = th.className.replace(/\bsorting_(asc|desc)\b/g, "").trim();
      if (sorted) th.classList.add(this.sortAsc ? "sorting_asc" : "sorting_desc");
      th.setAttribute("aria-label", `${th.textContent}: activate to sort column ${next}`);
      if (sorted) th.setAttribute("aria-sort", this.sortAsc ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });

    const all = this.pageLength === -1;
    const pages = all ? 1 : Math.max(1, Math.ceil(this.filtered.length / this.pageLength));
    this.page = Math.min(this.page, pages - 1);
    const start = all ? 0 : this.page * this.pageLength;
    const end = all ? this.filtered.length : start + this.pageLength;
    const visible = this.filtered.slice(start, end);

    if (!visible.length) {
      const td = el("td", { valign: "top", colspan: String(this.headers.length), class: "dataTables_empty" },
        !this.loaded ? "Loading..." : this.rows.length ? "No matching records found" : this.emptyText);
      this.tbody.replaceChildren(el("tr", { class: "odd" }, td));
    } else {
      this.tbody.replaceChildren(
        ...visible.map((i, n) => {
          const tr = el("tr", { class: n % 2 ? "even" : "odd" });
          this.rows[i].cells.forEach((cell, c) => {
            const td = document.createElement("td");
            if (c === this.sortColumn) td.className = "sorting_1";
            td.innerHTML = cell == null ? "" : String(cell);
            tr.append(td);
          });
          return tr;
        }),
      );
    }
    this.renderPagination(pages);
  }

  private renderPagination(pages: number): void {
    const id = this.id;
    let idx = 0;
    const item = (label: string, page: number | null, cls: string, liId?: string) => {
      const a = el("a", { href: "#", "aria-controls": id, "data-dt-idx": String(idx++), tabindex: "0", class: "page-link" }, label);
      const disabled = cls.includes("disabled");
      a.addEventListener("click", (e) => {
        e.preventDefault();
        if (disabled || page === null) return;
        this.page = page;
        this.render();
      });
      const li = el("li", { class: `paginate_button page-item ${cls}` }, a);
      if (liId) li.id = liId;
      return li;
    };

    // DataTables' "simple_numbers" with 7 buttons
    const p = this.page;
    const numbers: (number | null)[] = [];
    const range = (from: number, to: number) => {
      for (let i = from; i < to; i++) numbers.push(i);
    };
    if (pages <= 7) range(0, pages);
    else if (p <= 3) {
      range(0, 5);
      numbers.push(null, pages - 1);
    } else if (p >= pages - 4) {
      numbers.push(0, null);
      range(pages - 5, pages);
    } else {
      numbers.push(0, null);
      range(p - 1, p + 2);
      numbers.push(null, pages - 1);
    }

    const empty = this.filtered.length === 0;
    this.pagination.replaceChildren(
      item("Previous", p - 1, `previous${p === 0 ? " disabled" : ""}`, `${id}_previous`),
      ...(empty ? [] : numbers.map((n) =>
        n === null ? item("…", null, "disabled", `${id}_ellipsis`) : item(String(n + 1), n, n === p ? "active" : ""),
      )),
      item("Next", p + 1, `next${p >= pages - 1 ? " disabled" : ""}`, `${id}_next`),
    );
  }
}
