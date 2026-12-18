// Moderator actions.
import { WEBHOOK_URL_HELP } from "astro:env/server";
import { execute, query, queryOne, transaction } from "./db";
import type { SessionUser } from "./auth";
import type { Status } from "./reviews";
import { sendHelpWebhook } from "./webhook";

type Professor = { id: number; name: string; slug: string | null; type: string; status: Status; created_at: Date };
export const getProfessor = (id: number) => queryOne<Professor>("SELECT * FROM home_professor WHERE id = ?", [id]);

const slugInUse = (slug: string, name: string) =>
  `Slug '${slug}' is already in use by '${name}'. Please merge these professors together if they are the same person.`;

// ------------------------------------------------------------------ reviews

export type ReviewNotifier = (review: { userId: number; status: Status; professor: Professor }) => void | Promise<void>;

export async function verifyReview(reviewId: number, status: Status, mod: SessionUser, notify?: ReviewNotifier) {
  const review = await queryOne<{ id: number; user_id: number | null; professor_id: number }>(
    "SELECT id, user_id, professor_id FROM home_review WHERE id = ?",
    [reviewId],
  );
  if (!review) return { success: false, error_msg: "Review not found" };

  await execute("UPDATE home_review SET status = ?, updater_id = ?, updated_at = ? WHERE id = ?", [status, mod.id, new Date(), reviewId]);
  const professor = (await getProfessor(review.professor_id))!;
  let warning: string | null = null;
  if (professor.status === "pending") {
    warning = `This review is associated with an unverified ${professor.type}. Please verify ${professor.type} ${professor.name} (${professor.id}) as soon as possible.`;
  }
  if (review.user_id && notify) {
    Promise.resolve(notify({ userId: review.user_id, status, professor })).catch((e) => console.error("review email failed", e));
  }
  return { success: true, review_id: reviewId, verified_status: status === "pending" ? "unverified" : status, warning };
}

export async function reviewHelp(reviewId: number, adminUrl: string) {
  const r = await queryOne<{ content: string; rating: number; grade: string | null; anonymous: number; username: string | null; prof_name: string; course_name: string | null }>(
    `SELECT r.content, r.rating, r.grade, r.anonymous, u.username, p.name AS prof_name, c.name AS course_name
       FROM home_review r JOIN home_professor p ON p.id = r.professor_id
       LEFT JOIN home_course c ON c.id = r.course_id LEFT JOIN home_user u ON u.id = r.user_id
      WHERE r.id = ?`,
    [reviewId],
  );
  if (!r) return { success: false, error_msg: "Review not found" };
  if (!WEBHOOK_URL_HELP) {
    return { success: true, response: "Didn't send help request because WEBHOOK_URL_HELP is not set" };
  }
  const text = r.content.length <= 1000 ? r.content : `${r.content.slice(0, 1000)}...`;
  await sendHelpWebhook({
    embeds: [{
      title: r.prof_name,
      description: "\n",
      url: adminUrl,
      fields: [
        { name: "Reviewer", value: r.anonymous || !r.username ? "Anonymous" : r.username, inline: true },
        { name: "Rating", value: String(r.rating), inline: true },
        { name: "Course", value: r.course_name ?? "N/A", inline: true },
        { name: "Grade", value: r.grade ?? "N/A", inline: true },
        { name: "Review", value: text, inline: false },
      ],
    }],
  });
  return { success: true, response: "Help request sent" };
}

// --------------------------------------------------------------- professors

/** fuzzywuzzy's fuzz.ratio (python-Levenshtein): 2*LCS / (len(a)+len(b)), as 0-100. */
export function fuzzRatio(a: string, b: string): number {
  if (!a.length && !b.length) return 100;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : Math.max(prev[j], prev[j - 1]);
      diag = tmp;
    }
  }
  return Math.round((200 * prev[b.length]) / (a.length + b.length));
}

async function findSimilar(name: string, tolerance: number) {
  const verified = await query<{ id: number; name: string; slug: string }>("SELECT id, name, slug FROM home_professor WHERE status = 'verified'");
  return verified
    .map((p) => ({ ...p, ratio: fuzzRatio(name, p.name) }))
    .filter((p) => p.ratio > tolerance)
    .sort((a, b) => b.ratio - a.ratio);
}

/** Courses tied to a professor through reviews, professor_course, or grades. */
async function professorCourses(id: number): Promise<string[]> {
  const rows = await query<{ name: string }>(
    `SELECT c.name FROM home_course c WHERE c.id IN (
       SELECT course_id FROM home_review WHERE professor_id = ? AND course_id IS NOT NULL
       UNION SELECT course_id FROM home_professor_course WHERE professor_id = ?
       UNION SELECT course_id FROM home_grade WHERE professor_id = ?)
     ORDER BY c.name`,
    [id, id, id],
  );
  return rows.map((r) => r.name);
}

async function createAutoslug(name: string): Promise<string | null> {
  const parts = name.trim().split(/\s+/);
  const exists = async (slug: string) =>
    !!(await queryOne("SELECT 1 FROM home_professor WHERE status = 'verified' AND slug = ?", [slug]));
  let slug = parts[parts.length - 1].toLowerCase();
  if (await exists(slug)) {
    slug = `${parts[parts.length - 1]}_${parts[0]}`.toLowerCase();
    if (await exists(slug)) return null;
  }
  return slug;
}

/** The verified professors whose names are like an unverified professor's,
 * with the courses of each: for a moderator to check before verifying. */
export async function similarProfessors(id: number) {
  const professor = await getProfessor(id);
  if (!professor) return null;
  const similar = await findSimilar(professor.name, 70);
  return {
    professor: { id: professor.id, name: professor.name, type: professor.type, courses: await professorCourses(professor.id) },
    similar: await Promise.all(similar.map(async (p) => ({ id: p.id, name: p.name, slug: p.slug, courses: await professorCourses(p.id) }))),
  };
}

/** The professor a moderator typed as a merge target: by slug, else by name. */
export async function findMergeTarget(text: string): Promise<{ id: number } | { error: string }> {
  const t = text.trim();
  if (!t) return { id: -1 };
  const bySlug = await queryOne<{ id: number }>("SELECT id FROM home_professor WHERE slug = ? AND status != 'rejected'", [t.toLowerCase()]);
  if (bySlug) return bySlug;
  const byName = await query<{ id: number }>("SELECT id FROM home_professor WHERE name = ? AND status != 'rejected' LIMIT 2", [t]);
  if (byName.length > 1) return { error: "More than one professor has that name. Enter the slug instead." };
  return byName[0] ?? { error: "The highlighted name doesn't exist" };
}

export async function verifyProfessor(id: number, status: Status, override: boolean) {
  const professor = await getProfessor(id);
  if (!professor) return { success: false, error_msg: "Professor not found" };
  let slug = professor.slug;

  if (status === "verified") {
    if (!slug) {
      if (!override) {
        const similar = await findSimilar(professor.name, 70);
        if (similar.length) return { success: false, needs: "similar" as const };
      }
      slug = await createAutoslug(professor.name);
      if (!slug) {
        return {
          success: false,
          needs: "slug" as const,
          message: `The name '${professor.name}' cannot be slugged automatically. Please enter a slug below.`,
        };
      }
    }
  } else {
    slug = null;
  }

  await transaction(async (conn) => {
    await execute("UPDATE home_professor SET status = ?, slug = ? WHERE id = ?", [status, slug, id], conn);
    if (status === "rejected") await execute("UPDATE home_review SET status = 'rejected' WHERE professor_id = ?", [id], conn);
  });
  return { success: true, id, type: professor.type, status: status === "pending" ? "unverified" : status };
}

export async function setProfessorSlug(id: number, rawSlug: string) {
  const professor = await getProfessor(id);
  if (!professor) return { success: false, error_msg: "Professor not found" };
  const slug = rawSlug.toLowerCase().trim().replaceAll(" ", "_");
  if (!slug) return { success: false, error_msg: "You must enter a slug" };
  const taken = await queryOne<{ name: string }>("SELECT name FROM home_professor WHERE slug = ?", [slug]);
  if (taken) return { success: false, error_msg: slugInUse(slug, taken.name) };
  await execute("UPDATE home_professor SET slug = ?, status = 'verified' WHERE id = ?", [slug, id]);
  return { success: true, id, type: professor.type };
}

export async function editProfessor(id: number, input: { name: string; slug: string; type: string }) {
  const professor = await getProfessor(id);
  if (!professor) return { success: false, errors: { name: "Professor not found" } };
  const errors: Record<string, string> = {};
  const changes: { name?: string; slug?: string; type?: string } = {};

  const name = input.name.trim();
  if (name && name !== professor.name) {
    const dup = await queryOne("SELECT 1 FROM home_professor WHERE name = ? AND id != ?", [name, id]);
    if (dup) errors.name = "A professor with this name already exists";
    else changes.name = name;
  }
  const slug = input.slug.trim().toLowerCase().replaceAll(" ", "_");
  if (slug && slug !== professor.slug) {
    const dup = await queryOne<{ name: string }>("SELECT name FROM home_professor WHERE slug = ? AND id != ?", [slug, id]);
    if (dup) errors.slug = slugInUse(slug, dup.name);
    else changes.slug = slug;
  }
  if (input.type && input.type !== professor.type) {
    if (input.type !== "professor" && input.type !== "TA") errors.type = "Select a valid choice.";
    else changes.type = input.type;
  }
  if (Object.keys(errors).length) return { success: false, errors };

  const sets = Object.keys(changes).map((k) => `${k} = ?`);
  if (sets.length) await execute(`UPDATE home_professor SET ${sets.join(", ")} WHERE id = ?`, [...Object.values(changes), id]);
  return { success: true, professor_type: professor.type, ...changes };
}

/** Move all of `subjectId`'s data to `targetId`, record an alias, delete the subject. */
export async function mergeProfessors(subjectId: number, targetId: number) {
  const errors: Record<string, string> = {};
  if (!(subjectId >= 0)) errors.merge_subject = "This field cannot be empty";
  if (!(targetId >= 0)) errors.merge_target = "You must enter a professor to merge with";
  if (!errors.merge_subject && !errors.merge_target && subjectId === targetId) errors.merge_target = "You can't merge someone with themselves";
  if (Object.keys(errors).length) return { success: false, errors };

  const [subject, target] = await Promise.all([getProfessor(subjectId), getProfessor(targetId)]);
  const live = (p?: Professor) => p && p.status !== "rejected";
  if (!live(subject) || !live(target)) {
    const msg = `The highlighted ${!subject && !target ? "names don't" : "name doesn't"} exist`;
    if (!live(subject)) errors.merge_subject = msg;
    if (!live(target)) errors.merge_target = msg;
    return { success: false, errors };
  }

  await transaction(async (conn) => {
    for (const table of ["home_professor_course", "home_review", "home_grade", "home_professor_alias"]) {
      await execute(`UPDATE ${table} SET professor_id = ? WHERE professor_id = ?`, [targetId, subjectId], conn);
    }
    const aliasExists = await queryOne("SELECT 1 FROM home_professor_alias WHERE alias = ?", [subject!.name], conn);
    const sameName = await queryOne<{ n: number }>(
      "SELECT COUNT(*) AS n FROM home_professor WHERE name = ? AND status != 'rejected'",
      [subject!.name],
      conn,
    );
    if (!aliasExists && sameName!.n <= 1) {
      await execute("INSERT INTO home_professor_alias (alias, professor_id) VALUES (?, ?)", [subject!.name, targetId], conn);
    }
    // the merged professor's sections can't be moved (duplicates), so drop them
    await execute("DELETE FROM home_professor_section WHERE professor_id = ?", [subjectId], conn);
    await execute("DELETE FROM home_professor WHERE id = ?", [subjectId], conn);
  });
  return { success: true, target_slug: target!.slug };
}

export async function deleteProfessor(id: number) {
  const professor = await getProfessor(id);
  if (!professor) return { success: false, error_msg: "Professor not found" };
  const has = await queryOne<{ reviews: number; grades: number; courses: number }>(
    `SELECT EXISTS(SELECT 1 FROM home_review WHERE professor_id = ? AND status = 'verified') AS reviews,
            EXISTS(SELECT 1 FROM home_grade WHERE professor_id = ?) AS grades,
            EXISTS(SELECT 1 FROM home_professor_course WHERE professor_id = ?) AS courses`,
    [id, id, id],
  );
  const data = (["review", "grade", "course"] as const).filter((k) => has![`${k}s`]);
  if (data.length) {
    const list = data.length === 1 ? data[0] : data.length === 2 ? `${data[0]} and ${data[1]}` : `${data[0]}, ${data[1]}, and ${data[2]}`;
    return {
      success: false,
      id,
      error_msg: `This ${professor.type} still has ${list} data and cannot be deleted! Please merge this ${professor.type} then try again.`,
    };
  }
  await transaction(async (conn) => {
    // unverified reviews, aliases, and sections go with the professor
    for (const table of ["home_review", "home_professor_alias", "home_professor_section"]) {
      await execute(`DELETE FROM ${table} WHERE professor_id = ?`, [id], conn);
    }
    await execute("DELETE FROM home_professor WHERE id = ?", [id], conn);
  });
  return { success: true, id, type: professor.type };
}

/** The id of the merge dialog for a subject (and a fixed target), for the
 * buttons that open it and for the moderate action to reopen it with errors. */
export const mergeDialogId = (subject: { id: number }, target?: { id: number }) =>
  target ? `merge-modal-${subject.id}-${target.id}` : `merge-modal-${subject.id}`;

// ------------------------------------------------------------- the queue

/** Professors waiting for a moderator, oldest first. */
export const pendingProfessors = () =>
  query<{ id: number; name: string; type: string }>("SELECT id, name, type FROM home_professor WHERE status = 'pending' ORDER BY id");

/** How many professors and reviews are waiting for a moderator. */
export const unverifiedCount = async () =>
  (await queryOne<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM home_professor WHERE status = 'pending')
          + (SELECT COUNT(*) FROM home_review WHERE status = 'pending') AS n`,
  ))?.n ?? 0;
