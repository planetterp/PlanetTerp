// Moderator actions client. Talks to POST /admin.
import $ from "@/scripts/bootstrap";

type Json = Record<string, any>;

async function post(action: string, fields: Record<string, string | number | boolean>): Promise<Json> {
  const body = new URLSearchParams({ action_type: action });
  for (const [k, v] of Object.entries(fields)) body.set(k, String(v));
  const res = await fetch("/admin", { method: "POST", body });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function flash(message: string, kind: "success" | "danger" | "warning" = "success") {
  const box = document.getElementById("admin-tool-response");
  if (!box) return alert(message);
  const alertEl = document.createElement("div");
  alertEl.className = `alert alert-${kind} text-center`;
  alertEl.textContent = message;
  box.replaceChildren(alertEl);
  setTimeout(() => alertEl.remove(), 10000);
}

const modal = (id: string) => ({
  show: () => $(`#${id}`).modal("show"),
  hide: () => $(`#${id}`).modal("hide"),
});

/** Keep the tab badges and navbar count in sync after rows are removed. */
function refreshCounts(removedFromQueue: number) {
  const nav = document.getElementById("unverified_count");
  if (nav) nav.textContent = String(Math.max(0, Number(nav.textContent) - removedFromQueue));
  const reviews = document.getElementById("review-counter");
  if (reviews && document.getElementById("reviews-noscroll")) {
    reviews.textContent = String(document.querySelectorAll("#reviews-noscroll tr[id^='review-']").length);
  }
  const profs = document.getElementById("professor-counter");
  if (profs) profs.textContent = String(document.querySelectorAll("tr[id^='professor-']").length);
}

function openMerge(subject: { id: string; name: string }, target?: { id: string; name: string }) {
  const form = document.getElementById("merge-form") as HTMLFormElement;
  const f = form.elements as any;
  f.merge_subject.value = subject.name;
  f.subject_id.value = subject.id;
  f.merge_target.value = target?.name ?? "";
  f.target_id.value = target?.id ?? "-1";
  form.querySelector<HTMLElement>("[data-merge-errors]")!.textContent = "";
  form.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  $(".modal.show").modal("hide");
  modal("merge-modal").show();
}

async function professorAction(id: string, action: "verified" | "rejected" | "pending" | "professor_delete", override = false) {
  const data =
    action === "professor_delete"
      ? await post("professor_delete", { id_: id })
      : await post("professor_verify", { id_: id, verified: action, override });

  if (data.needs === "similar") {
    const title = document.querySelector<HTMLElement>("[data-info-title]")!;
    title.innerHTML = "";
    title.append(
      `This ${data.professor.type} might be a duplicate of one of the professors below.`,
      document.createElement("br"),
      Object.assign(document.createElement("i"), { textContent: data.professor.name }),
      ` (${data.professor.id}) has taught: ${data.professor.courses.join(", ") || "No Courses"}`,
    );
    const rows = document.querySelector<HTMLElement>("[data-info-rows]")!;
    rows.replaceChildren(
      ...data.similar.map((p: Json) => {
        const tr = document.createElement("tr");
        tr.className = "row";
        const name = document.createElement("td");
        name.className = "col-3 text-center";
        name.append(Object.assign(document.createElement("a"), { href: `/professor/${p.slug}`, target: "_blank", textContent: p.name }), document.createElement("br"), ` (ID: ${p.id})`);
        const courses = document.createElement("td");
        courses.className = "col-6 text-center";
        courses.textContent = p.courses.join(", ") || "No Courses";
        const act = document.createElement("td");
        act.className = "col-3 text-center";
        const btn = Object.assign(document.createElement("button"), { className: "btn btn-primary", textContent: "Merge" });
        btn.addEventListener("click", () =>
          openMerge({ id: String(data.professor.id), name: data.professor.name }, { id: String(p.id), name: p.name }),
        );
        act.append(btn);
        tr.append(name, courses, act);
        return tr;
      }),
    );
    document.querySelector<HTMLElement>("[data-info-verify]")!.onclick = () => {
      modal("info-modal").hide();
      professorAction(id, "verified", true);
    };
    modal("info-modal").show();
    return;
  }
  if (data.needs === "slug") {
    document.getElementById("slug-modal-label")!.textContent = data.message;
    const form = document.getElementById("slug-form") as HTMLFormElement;
    (form.elements as any).professor_id.value = data.professor.id;
    (form.elements as any).slug.value = "";
    modal("slug-modal").show();
    return;
  }
  if (!data.success) return flash(`Error: ${data.error_msg}`, "danger");

  if (data.status === "unverified") {
    window.location.href = "/";
    return;
  }
  // rejecting a professor rejects their pending reviews too
  let removed = 1;
  if (data.status === "rejected") {
    document.querySelectorAll(`.unverified_review_${id}`).forEach((el) => {
      el.closest("tr")?.remove();
      removed++;
    });
  }
  document.getElementById(`professor-${id}`)?.remove();
  refreshCounts(removed);
  if (action === "professor_delete") flash(`${data.type} deleted`);
}

export function initAdminActions(): void {
  document.addEventListener("click", async (e) => {
    const target = e.target instanceof Element ? e.target : null;

    const reviewBtn = target?.closest<HTMLElement>("[data-review-action]");
    if (reviewBtn) {
      const id = reviewBtn.dataset.reviewId!;
      const action = reviewBtn.dataset.reviewAction!;
      if (action === "review_help") {
        const data = await post("review_help", { id_: id });
        return flash(data.success ? data.response : `Error: ${data.error_msg}`, data.success ? "success" : "danger");
      }
      const data = await post("review_verify", { id_: id, verified: action });
      if (!data.success) return flash(`Error: ${data.error_msg}`, "danger");
      if (data.verified_status === "unverified") return location.reload();
      document.getElementById(`review-${id}`)?.remove();
      refreshCounts(1);
      if (data.warning) flash(data.warning, "warning");
      return;
    }

    const profBtn = target?.closest<HTMLElement>("[data-professor-action]");
    if (profBtn) {
      return professorAction(profBtn.dataset.professorId!, profBtn.dataset.professorAction as any);
    }

    const mergeBtn = target?.closest<HTMLElement>("[data-merge-subject-id]");
    if (mergeBtn) {
      return openMerge({ id: mergeBtn.dataset.mergeSubjectId!, name: mergeBtn.dataset.mergeSubjectName! });
    }
  });

  const mergeForm = document.getElementById("merge-form") as HTMLFormElement | null;
  const mergeTarget = mergeForm?.querySelector<HTMLInputElement>("[name=merge_target]");
  mergeTarget?.addEventListener("autocomplete:select", (e) => {
    (mergeForm!.elements as any).target_id.value = (e as CustomEvent).detail.result.pk;
  });
  mergeTarget?.addEventListener("input", () => {
    (mergeForm!.elements as any).target_id.value = "-1";
  });
  mergeForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = mergeForm.elements as any;
    const data = await post("professor_merge", { subject_id: f.subject_id.value, target_id: f.target_id.value });
    if (data.success) {
      if (location.pathname.startsWith("/professor/")) location.pathname = `/professor/${data.target_slug}`;
      else location.reload();
      return;
    }
    const errors = data.errors ?? {};
    f.merge_subject.classList.toggle("is-invalid", !!errors.merge_subject);
    f.merge_target.classList.toggle("is-invalid", !!errors.merge_target);
    mergeForm.querySelector<HTMLElement>("[data-merge-errors]")!.textContent = errors.merge_target ?? errors.merge_subject ?? "";
  });

  const slugForm = document.getElementById("slug-form") as HTMLFormElement | null;
  slugForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = slugForm.elements as any;
    const data = await post("professor_slug", { professor_id: f.professor_id.value, slug: f.slug.value });
    const err = slugForm.querySelector<HTMLElement>("[data-slug-error]")!;
    if (!data.success) {
      f.slug.classList.add("is-invalid");
      err.textContent = data.error_msg;
      return;
    }
    f.slug.classList.remove("is-invalid");
    modal("slug-modal").hide();
    document.getElementById(`professor-${data.id}`)?.remove();
    refreshCounts(1);
    flash(`Successfully slugged and verified ${data.type}.`);
  });

  // professor page: edit modal
  const editForm = document.getElementById("edit-professor-form") as HTMLFormElement | null;
  editForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = editForm.elements as any;
    const data = await post("professor_edit", { id_: f.id_.value, name: f.name.value, slug: f.slug.value, type: f.type.value });
    for (const key of ["name", "slug", "type"]) {
      const msg = data.errors?.[key];
      f[key].classList.toggle("is-invalid", !!msg);
      editForm.querySelector<HTMLElement>(`[data-edit-error="${key}"]`)!.textContent = msg ?? "";
    }
    if (!data.success) return;
    if (data.slug) return location.assign(`/professor/${data.slug}`);
    if (data.type) return location.reload();
    if (data.name) {
      document.querySelector("#professor-name strong")!.textContent = data.name;
      flash(`${data.professor_type} updated successfully`);
    }
    modal("edit-professor-modal").hide();
  });
}
