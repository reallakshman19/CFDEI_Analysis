import type { EmpiricalFieldMap, EmpiricalLofBand } from "@g3d/core-contracts";

export class NumericalDomainError extends Error {
  constructor(message: string) {
    super(`NUMERICAL_INVALID: ${message}`);
    this.name = "NumericalDomainError";
  }
}

export function numField(v: EmpiricalFieldMap, name: string, min = -Infinity, strict = false): number {
  const raw = v[name];
  if (
    raw === undefined ||
    (typeof raw === "string" && !raw.trim()) ||
    (typeof raw !== "string" && typeof raw !== "number")
  ) {
    throw new Error(`${name} is required`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || (strict ? n <= min : n < min)) {
    throw new Error(`${name} is outside its numerical domain`);
  }
  return n;
}

export function optField(
  v: EmpiricalFieldMap,
  name: string,
  min = -Infinity,
  strict = false
): number | undefined {
  const raw = v[name];
  return raw === undefined || raw === "" ? undefined : numField(v, name, min, strict);
}

export function boolField(v: EmpiricalFieldMap, name: string, fallback?: boolean): boolean {
  const raw = v[name];
  if (typeof raw === "boolean") return raw;
  if (raw === "true" || raw === "yes" || raw === 1) return true;
  if (raw === "false" || raw === "no" || raw === 0) return false;
  if (fallback !== undefined && (raw === undefined || raw === "")) return fallback;
  throw new Error(`${name} must be boolean`);
}

export function selectField<T extends string>(
  v: EmpiricalFieldMap,
  name: string,
  allowed: readonly T[]
): T {
  const value = v[name];
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new Error(`Select ${name}`);
  }
  return value as T;
}

export function closeTo(a: number, b: number, tol = 1e-4): boolean {
  return Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b), 1e-12);
}

export function finiteNum(n: unknown, label: string): number {
  if (typeof n !== "number" || !Number.isFinite(n)) {
    throw new NumericalDomainError(`${label} is non-finite or not numeric`);
  }
  return n;
}

export function posNum(n: unknown, label: string): number {
  const v = finiteNum(n, label);
  if (v <= 0) {
    throw new NumericalDomainError(`${label} is nonpositive or unrepresentable`);
  }
  return v;
}

export function prod(a: number, b: number, label: string): number {
  const v = finiteNum(a * b, label);
  if (a !== 0 && b !== 0 && v === 0) {
    throw new NumericalDomainError(`${label} underflow`);
  }
  return v;
}

export function quot(a: number, b: number, label: string): number {
  posNum(b, `${label} denominator`);
  const v = finiteNum(a / b, label);
  if (a !== 0 && v === 0) {
    throw new NumericalDomainError(`${label} underflow`);
  }
  return v;
}

export function lofToBand(lof: number | null | undefined): EmpiricalLofBand {
  if (lof === null || lof === undefined || !Number.isFinite(lof)) return "UNASSESSED";
  if (lof >= 1) return "VERY_HIGH";
  if (lof >= 0.5) return "HIGH";
  if (lof >= 0.3) return "MEDIUM";
  return "LOW";
}
