// Validation for the review and add-professor forms.
import { queryOne } from "./db";
import { REVIEW_GRADES } from "./reviews";

export type FieldErrors = Record<string, string>;

/** The id of a field's error message in one review form ("review" or "add"). */
export const fieldErrorId = (form: string, field: string) => `${field}_errors_${form}`;

/** For a field with an error: marks it invalid and points it at its error
 * message, so screen readers read the error with the field. */
export const errorAttrs = (form: string, errors: FieldErrors, field: string) =>
  errors[field] ? { "aria-invalid": "true" as const, "aria-describedby": fieldErrorId(form, field) } : {};

/** A field's classes, plus Bootstrap's is-invalid when it has an error. */
export const invalidClass = (errors: FieldErrors, field: string, base: string) =>
  errors[field] ? `${base} is-invalid` : base;

const COURSE_NOT_FOUND =
  "The course you specified is not in our database. If you think it should be, please email us at admin@planetterp.com.";
const INVALID_GRADE =
  "Invalid grade entered. Please copy your review, refresh the page, and try again. If the error persists, please email us at admin@planetterp.com";

// strip leading/trailing whitespace
const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};
const blank = (s: string) => s.trim() === "";

async function courseId(name: string): Promise<number | null> {
  const row = await queryOne<{ id: number }>("SELECT id FROM home_course WHERE name = ?", [name]);
  return row?.id ?? null;
}

type Common = { content: string; rating: number; grade: string | null; anonymous: boolean };

function validateCommon(form: FormData, errors: FieldErrors): Common {
  const grade = str(form, "grade");
  if (grade && !(REVIEW_GRADES as readonly string[]).includes(grade)) errors.grade = INVALID_GRADE;

  const ratingRaw = str(form, "rating");
  const rating = Number(ratingRaw);
  if (blank(ratingRaw)) errors.rating = "You must rate the instructor";
  else if (!Number.isInteger(rating)) errors.rating = "Enter a whole number.";
  else if (rating < 1 || rating > 5) errors.rating = "The rating must be between 1 and 5";

  const content = str(form, "content");
  if (content.length > 10000) errors.content = `Ensure this value has at most 10000 characters (it has ${content.length}).`;
  else if (blank(content)) errors.content = "You must write a review";

  return { content, rating, grade: grade || null, anonymous: form.get("anonymous") === "on" };
}

/** Review of an existing professor. */
export async function validateReviewForm(form: FormData) {
  const errors: FieldErrors = {};
  const common = validateCommon(form, errors);

  const course = str(form, "course");
  const other = str(form, "other_course");
  let courseName: string | null = null;
  if (course === "other") {
    if (blank(other)) errors.other_course = "Please specify a course or select one from the dropdown above";
    else courseName = other;
  } else if (course !== "") {
    courseName = course;
  }

  let cId: number | null = null;
  if (courseName) {
    cId = await courseId(courseName.replaceAll(" ", ""));
    if (cId === null) errors.other_course = COURSE_NOT_FOUND;
  }
  return { errors, data: { ...common, courseId: cId } };
}

/** New professor/TA plus their first review. */
export async function validateAddForm(form: FormData) {
  const errors: FieldErrors = {};
  const common = validateCommon(form, errors);

  const name = str(form, "name");
  if (blank(name)) errors.name = "You must specify the instructor's name";

  const type = str(form, "type_");
  if (blank(type)) errors.type_ = "You must specify the instructor's type";
  else if (type !== "professor" && type !== "TA") errors.type_ = `Select a valid choice. ${type} is not one of the available choices.`;

  const course = str(form, "course");
  let cId: number | null = null;
  if (course) {
    cId = await courseId(course);
    if (cId === null) errors.course = COURSE_NOT_FOUND;
  }
  return { errors, data: { ...common, name, type, courseId: cId } };
}
