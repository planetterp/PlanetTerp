// JSON rendering matching DRF's JSONRenderer (json.dumps with ensure_ascii=False
// and compact separators). Python renders floats differently from JS (`4.0` vs
// `4`, `1e-05` vs `1e-5`), so values serialized from Python floats are wrapped
// in `PyFloat` to keep the exact output (and type, for Python clients).

export class PyFloat {
  constructor(readonly value: number) {}
}

/** Wrap a nullable number that the previous API returned as a Python float. */
export const pyFloat = (v: number | null | undefined): PyFloat | null =>
  v == null ? null : new PyFloat(Number(v));

export function pyFloatRepr(n: number): string {
  if (Number.isNaN(n)) return "NaN";
  if (n === Infinity) return "Infinity";
  if (n === -Infinity) return "-Infinity";
  // JS and Python both print the shortest round-tripping digits; they only
  // differ in exponent formatting and the trailing ".0" for integral values.
  // Python uses exponent notation when exp < -4 or exp >= 16.
  const [mantissa, expStr] = n.toExponential().split("e");
  const exp = Number(expStr);
  if (exp < -4 || exp >= 16) {
    return `${mantissa}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  // within this range JS never uses exponent notation
  const fixed = String(n);
  return fixed.includes(".") ? fixed : `${fixed}.0`;
}

export function pyJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (value instanceof PyFloat) return pyFloatRepr(value.value);
  if (typeof value === "string") {
    return JSON.stringify(value).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
  }
  if (typeof value === "number") {
    // integers (Python ints); non-integers shouldn't reach here unwrapped
    return Number.isInteger(value) ? String(value) : pyFloatRepr(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return `[${value.map(pyJson).join(",")}]`;
  if (typeof value === "object") {
    const parts = Object.entries(value as Record<string, unknown>).map(
      ([k, v]) => `${pyJson(k)}:${pyJson(v)}`,
    );
    return `{${parts.join(",")}}`;
  }
  throw new TypeError(`cannot serialize ${typeof value}`);
}
