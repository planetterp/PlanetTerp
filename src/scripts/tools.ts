// Shared client helpers for the /tools pages.

/** Show a server error message the way the jQuery tools pages did. */
export function showToolError(container: HTMLElement, message: string): void {
  const alert = document.createElement("div");
  alert.className = "alert alert-danger text-center";
  const strong = document.createElement("strong");
  strong.textContent = "Error:";
  alert.append(strong, " ", message);
  container.replaceChildren(alert, document.createElement("br"));
}
