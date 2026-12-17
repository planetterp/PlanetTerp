// Replacement for jQuery UI autocomplete, backed by GET /autocomplete.
//
// Usage: <input data-autocomplete="professor,course" data-autocomplete-action="navigate">
//   data-autocomplete           comma-separated types to search ("professor", "course")
//   data-autocomplete-action    "navigate" (go to the result's page) or "fill" (default:
//                               put the result's name in the input)
// A "autocomplete:select" CustomEvent with the result is dispatched on the input.

type Result = { label: string; result: { url?: string; name?: string; pk?: number } };

const MIN_LENGTH = 3;
const DELAY_MS = 100;
let menus = 0;

export function attachAutocomplete(input: HTMLInputElement): void {
  if (input.dataset.autocompleteAttached) return;
  input.dataset.autocompleteAttached = "1";
  input.setAttribute("autocomplete", "off");

  const types = (input.dataset.autocomplete || "professor,course").split(",");
  const action = input.dataset.autocompleteAction || "fill";

  const menu = document.createElement("ul");
  menu.id = `autocomplete-${++menus}`;
  menu.className = "ui-autocomplete ui-front ui-menu";
  menu.setAttribute("role", "listbox");
  menu.style.display = "none";
  // an ARIA combobox, so screen readers announce the suggestions and the
  // highlighted one while focus stays in the input
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", menu.id);
  input.setAttribute("aria-expanded", "false");
  menu.setAttribute("aria-label", "Suggestions");
  // in a modal <dialog> (the browser's top layer), the menu has to be inside it
  // to show above it; it's then placed against the viewport
  const dialog = input.closest("dialog");
  if (dialog) menu.style.position = "fixed";
  (dialog ?? document.body).appendChild(menu);

  let results: Result[] = [];
  let active = -1;
  let timer: number | undefined;
  let controller: AbortController | undefined;

  const position = () => {
    const rect = input.getBoundingClientRect();
    menu.style.top = `${rect.bottom + (dialog ? 0 : window.scrollY)}px`;
    menu.style.left = `${rect.left + (dialog ? 0 : window.scrollX)}px`;
    menu.style.width = `${rect.width}px`;
  };

  const close = () => {
    menu.style.display = "none";
    active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };

  const render = () => {
    menu.replaceChildren(
      ...results.map((r, i) => {
        const li = document.createElement("li");
        li.id = `${menu.id}-${i}`;
        li.className = "ui-menu-item";
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(i === active));
        const div = document.createElement("div");
        div.className = "ui-menu-item-wrapper" + (i === active ? " ui-state-active" : "");
        div.textContent = r.label;
        li.appendChild(div);
        li.addEventListener("mousedown", (e) => {
          e.preventDefault();
          select(r);
        });
        li.addEventListener("mouseenter", () => {
          active = i;
          render();
        });
        return li;
      }),
    );
    if (results.length) {
      position();
      menu.style.display = "block";
      input.setAttribute("aria-expanded", "true");
      if (active >= 0) input.setAttribute("aria-activedescendant", `${menu.id}-${active}`);
      else input.removeAttribute("aria-activedescendant");
    } else {
      close();
    }
  };

  const select = (r: Result) => {
    close();
    if (action === "navigate" && r.result.url) {
      window.location.href = r.result.url;
      return;
    }
    input.value = r.result.name ?? r.label;
    input.dispatchEvent(new CustomEvent("autocomplete:select", { detail: r, bubbles: true }));
  };

  const search = async () => {
    // copy-pasted professor names can include stray whitespace
    const term = input.value.trim();
    if (term.length < MIN_LENGTH) return close();
    controller?.abort();
    controller = new AbortController();
    const params = new URLSearchParams({ query: term });
    for (const t of types) params.append("types[]", t);
    for (const a of ["url", "name", "pk"]) params.append("return_attrs[]", a);
    try {
      const res = await fetch(`/autocomplete?${params}`, { signal: controller.signal });
      results = await res.json();
      active = -1;
      render();
    } catch (e) {
      if ((e as Error).name !== "AbortError") throw e;
    }
  };

  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(search, DELAY_MS);
  });
  input.addEventListener("keydown", (e) => {
    if (menu.style.display === "none") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = results.length;
      active = e.key === "ArrowDown" ? (active + 1) % n : (active - 1 + n) % n;
      render();
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      select(results[active]);
    } else if (e.key === "Escape") {
      e.preventDefault(); // close the menu, not a dialog it's in
      close();
    }
  });
  input.addEventListener("blur", close);
  window.addEventListener("resize", () => menu.style.display !== "none" && position());
}

export function attachAll(root: ParentNode = document): void {
  root.querySelectorAll<HTMLInputElement>("input[data-autocomplete]").forEach(attachAutocomplete);
}
