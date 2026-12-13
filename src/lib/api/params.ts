// /api/v1 query parameter parsing, with the same validation errors as the previous API.

/** Raised for invalid requests; rendered as HTTP 400 `{"error": message}`. */
export class ApiError extends Error {}

/** Python's repr() of a list of strings, e.g. `['true', 'false']`. */
const pyListRepr = (items: string[]) => `[${items.map((i) => `'${i}'`).join(", ")}]`;

/** Python's int() for strings: surrounding whitespace, a sign, and `_` digit separators. */
export function pyInt(s: string): number | null {
  const t = s.trim();
  if (!/^[+-]?\d+(?:_\d+)*$/.test(t)) return null;
  return Number(t.replace(/_/g, ""));
}

/** The last value wins for a repeated key, as in the previous API. */
function get(params: URLSearchParams, name: string): string | undefined {
  const all = params.getAll(name);
  return all.length ? all[all.length - 1] : undefined;
}

const REQUIRED = Symbol("required");
type Default<T> = T | typeof REQUIRED;

export function param(params: URLSearchParams, name: string): string;
export function param<T>(params: URLSearchParams, name: string, opts: { default: T; options?: string[] }): string | T;
export function param<T>(
  params: URLSearchParams,
  name: string,
  { default: def = REQUIRED as Default<T>, options }: { default?: Default<T>; options?: string[] } = {},
): string | T {
  const val = get(params, name);
  if (val === undefined) {
    if (def === REQUIRED) throw new ApiError(`${name} parameter is required`);
    return def;
  }
  if (options && !options.includes(val)) {
    throw new ApiError(`${name} parameter must be one of ${pyListRepr(options)}`);
  }
  return val;
}

export function paramInt(
  params: URLSearchParams,
  name: string,
  { default: def, min, max }: { default: number; min?: number; max?: number },
): number {
  const raw = get(params, name);
  if (raw === undefined) return def;
  const val = pyInt(raw);
  if (val === null) throw new ApiError(`${name} parameter must be a valid integer`);
  if (min !== undefined && val < min) throw new ApiError(`${name} parameter must be at least ${min}`);
  if (max !== undefined && val > max) throw new ApiError(`${name} parameter must be no more than ${max}`);
  return val;
}

export function paramBool(params: URLSearchParams, name: string, { default: def }: { default: boolean }): boolean {
  const val = param(params, name, { default: null, options: ["true", "false"] });
  if (val === null) return def;
  return val === "true";
}
