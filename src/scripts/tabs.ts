// Switches the tabs of src/styles/tabs.css: a click shows its pane and puts
// its id in the address without scrolling to it, as the link alone would.
for (const root of document.querySelectorAll<HTMLElement>(".pt-tabs")) {
  const links = [...root.querySelectorAll<HTMLAnchorElement>(":scope > .nav-tabs .nav-link")];
  const panes = [...root.querySelectorAll<HTMLElement>(":scope > .tab-content > .tab-pane")];
  // the pane with this id, or the first
  const show = (id: string) => {
    const shown = Math.max(0, panes.findIndex((p) => p.id === id));
    panes.forEach((p, i) => p.classList.toggle("active", i === shown));
    links.forEach((a, i) => a.classList.toggle("active", i === shown));
  };
  show(location.hash.slice(1));
  root.classList.add("pt-js");

  for (const link of links) {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      history.replaceState(history.state, "", link.hash);
      show(link.hash.slice(1));
    });
  }
  // another link to a tab, such as the navbar's Settings on /profile
  addEventListener("hashchange", () => show(location.hash.slice(1)));
}
