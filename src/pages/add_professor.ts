import type { APIRoute } from "astro";
import { execute, transaction } from "@/lib/db";
import { createReview } from "@/lib/reviews";
import { validateAddForm } from "@/lib/review-form";
import { sendUpdatesWebhook } from "@/lib/webhook";

export const POST: APIRoute = async ({ request, locals, url }) => {
  const { errors, data } = await validateAddForm(await request.formData());
  if (Object.keys(errors).length) return Response.json({ success: false, errors });

  await transaction(async (conn) => {
    const prof = await execute(
      "INSERT INTO home_professor (name, slug, type, status, created_at) VALUES (?, NULL, ?, 'pending', ?)",
      [data.name, data.type, new Date()],
      conn,
    );
    await createReview(
      {
        professorId: prof.insertId,
        courseId: data.courseId,
        userId: locals.user?.id ?? null,
        content: data.content,
        rating: data.rating,
        grade: data.grade,
        anonymous: !!locals.user && data.anonymous,
      },
      conn,
    );
  });
  sendUpdatesWebhook(url.origin);
  return Response.json({ success: true });
};
