// Astro Actions. `moderate` is every moderator form: the form posts to the
// page it's on (action={actions.moderate}), Astro runs this before rendering
// that page, and the page reads the outcome with Astro.getActionResult().
// `addProfessor` is the Add Professor/TA dialog's form, on every page; the
// middleware runs it (src/middleware.ts).
import { ActionError, defineAction } from "astro:actions";
import { queryOne } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/html";
import { siteOrigin } from "@/lib/site";
import { addProfessor } from "@/lib/professors";
import { validateAddForm } from "@/lib/review-form";
import { sendUpdatesWebhook } from "@/lib/webhook";
import type { Status } from "@/lib/reviews";
import {
  deleteProfessor, editProfessor, findMergeTarget, mergeDialogId, mergeProfessors, reviewHelp,
  setProfessorSlug, verifyProfessor, verifyReview, type ReviewNotifier,
} from "@/lib/admin";

/** The Add Professor/TA form's outcome: saved, or its errors and what was typed. */
export type AddProfessorResult = { added: true } | { added: false; errors: Record<string, string>; values: Record<string, string> };

/** What the page shows after a moderator form. */
export type ModerateResult = {
  /** an alert at the top of the page */
  message?: string;
  kind?: "success" | "danger" | "warning";
  /** a dialog to show open, with its form's errors and what was typed */
  dialog?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
  /** the professor the dialog is about */
  professorId?: number;
  /** the page is gone (an unverified or renamed professor): go here */
  redirect?: string;
};

export const server = {
  addProfessor: defineAction({
    accept: "form",
    handler: async (form: FormData, context): Promise<AddProfessorResult> => {
      const { errors, data } = await validateAddForm(form);
      if (Object.keys(errors).length) {
        const values = Object.fromEntries([...form].filter((e): e is [string, string] => typeof e[1] === "string"));
        return { added: false, errors, values };
      }
      const user = context.locals.user;
      await addProfessor(
        { name: data.name, type: data.type },
        {
          courseId: data.courseId,
          userId: user?.id ?? null,
          content: data.content,
          rating: data.rating,
          grade: data.grade,
          anonymous: !!user && data.anonymous,
        },
      );
      sendUpdatesWebhook(context.url.origin);
      return { added: true };
    },
  }),

  moderate: defineAction({
    accept: "form",
    handler: async (form: FormData, context): Promise<ModerateResult> => {
      const user = context.locals.user;
      if (!user?.isMod) throw new ActionError({ code: "FORBIDDEN", message: "Only moderators can do that" });
      const s = (k: string) => String(form.get(k) ?? "");
      const n = (k: string) => Number.parseInt(s(k), 10);
      const failed = (r: { error_msg?: string }): ModerateResult => ({ message: `Error: ${r.error_msg}`, kind: "danger" });
      const onProfessorPage = context.url.pathname.startsWith("/professor/");
      const id = n("id_");
      const action = s("action_type");

      // Admin.email_user: tell the reviewer their review's new status
      const emailReviewer: ReviewNotifier = async ({ userId, status, professor }) => {
        const reviewer = await queryOne<{ email: string | null; send_review_email: number }>(
          "SELECT email, send_review_email FROM home_user WHERE id = ?",
          [userId],
        );
        if (!reviewer?.send_review_email) return;
        const statusText = { pending: "Unverified", rejected: "Rejected", verified: "Verified" }[status];
        const site = siteOrigin(context.url);
        const message =
          `Your review for <a href="${site}/professor/${professor.slug}">${escapeHtml(professor.name)}</a> has been ${statusText.toLowerCase()}.<br />` +
          `<br /> If you would no longer like to receive review verification emails, you can disable them on ` +
          `<a href="${site}/profile#settings">your profile settings page</a>.`;
        sendEmail(reviewer, `PlanetTerp Review ${statusText}`, message);
      };

      switch (action) {
        case "review_verified":
        case "review_rejected":
        case "review_pending": {
          const r = await verifyReview(id, action.slice("review_".length) as Status, user, emailReviewer);
          if (!r.success) return failed(r);
          return r.warning ? { message: r.warning, kind: "warning" } : {};
        }
        case "review_help": {
          const r = await reviewHelp(id, `${context.url.origin}/admin`);
          return r.success ? { message: r.response } : failed(r);
        }
        case "professor_verified":
        case "professor_verify_anyway":
        case "professor_rejected":
        case "professor_pending": {
          const status = action === "professor_verify_anyway" ? "verified" : (action.slice("professor_".length) as Status);
          const r = await verifyProfessor(id, status, action === "professor_verify_anyway");
          if (r.needs === "similar") return { dialog: "info-modal", professorId: id };
          if (r.needs === "slug") return { dialog: "slug-modal", professorId: id };
          if (!r.success) return failed(r);
          // an unverified professor's page is gone
          return r.status === "unverified" && onProfessorPage ? { redirect: "/" } : {};
        }
        case "professor_delete": {
          const r = await deleteProfessor(id);
          return r.success ? { message: `${r.type} deleted` } : failed(r);
        }
        case "professor_edit": {
          const values = { name: s("name"), slug: s("slug"), type: s("type") };
          const r = await editProfessor(id, values);
          if (r.errors) return { dialog: "edit-professor-modal", errors: r.errors, values };
          if (r.slug) return { redirect: `/professor/${r.slug}` };
          return r.name || r.type ? { message: `${r.professor_type} updated successfully` } : {};
        }
        case "professor_merge": {
          const subject = { id: n("subject_id") };
          const done = (slug: string | null): ModerateResult => (onProfessorPage && slug ? { redirect: `/professor/${slug}` } : {});
          // a fixed target (from the possible duplicates), else the one typed
          if (s("target_id")) {
            const r = await mergeProfessors(subject.id, n("target_id"));
            if (!r.success) return { message: `Error: ${Object.values(r.errors ?? {}).join(" ")}`, kind: "danger" };
            return done(r.target_slug ?? null);
          }
          const values = { merge_target: s("merge_target") };
          const dialog = mergeDialogId(subject);
          const target = await findMergeTarget(values.merge_target);
          if ("error" in target) return { dialog, errors: { merge_target: target.error }, values };
          const r = await mergeProfessors(subject.id, target.id);
          if (!r.success) return { dialog, errors: r.errors, values };
          return done(r.target_slug ?? null);
        }
        case "professor_slug": {
          const professorId = n("professor_id");
          const r = await setProfessorSlug(professorId, s("slug"));
          if (!r.success) return { dialog: "slug-modal", professorId, errors: { slug: r.error_msg! }, values: { slug: s("slug") } };
          return { message: `Successfully slugged and verified ${r.type}.` };
        }
        default:
          throw new ActionError({ code: "BAD_REQUEST", message: "Unknown action" });
      }
    },
  }),
};
