// Client side of the auth/profile forms: POST the form with fetch and show the
// field errors the server returns ({ success, errors: { field: html }, message }).

export type FormResult = { success: boolean; errors?: Record<string, string>; message?: string };

export async function postForm(form: HTMLFormElement, url: string): Promise<FormResult> {
  const res = await fetch(url, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

/** Show (or clear) errors in each `[data-error-for=field]` element of `form`. */
export function showErrors(form: HTMLElement, errors: Record<string, string> = {}) {
  form.querySelectorAll<HTMLElement>("[data-error-for]").forEach((el) => {
    const field = el.dataset.errorFor!;
    const error = errors[field];
    // errors are escaped server side; some contain links (e.g. "reset your password")
    el.innerHTML = error ?? "";
    el.classList.toggle("d-block", !!error);
    form.querySelector(`[name="${field}"]`)?.classList.toggle("is-invalid", !!error);
  });
}

/** Wire `form` to POST to `url` on submit, calling `onResult` with the response. */
export function ajaxForm(form: HTMLFormElement | null, url: string, onResult: (r: FormResult) => void) {
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submit = form.querySelector<HTMLButtonElement>("[type=submit]");
    if (submit) submit.disabled = true;
    try {
      const result = await postForm(form, url);
      showErrors(form, result.errors);
      // clear password fields after a failed submit
      if (!result.success) form.querySelectorAll<HTMLInputElement>("input[type=password]").forEach((i) => (i.value = ""));
      onResult(result);
    } catch (err) {
      console.error(err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}
