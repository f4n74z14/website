/**
 * Active in dev servers, Vite test mode, and Node CLI test runners.
 * Reads literal `import.meta.env.PROD` / `import.meta.env.MODE` so Vite/Rollup
 * statically folds this to `false` and tree-shakes contract checks from `dist/`.
 */
export const CONTRACTS_ENABLED: boolean = !(
  typeof import.meta.env === "object" &&
  import.meta.env.PROD === true &&
  import.meta.env.MODE !== "test"
);

export class ContractError extends Error {
  readonly kind: "requires" | "ensures" | "invariant";

  constructor(kind: "requires" | "ensures" | "invariant", message: string) {
    super(`[DbC:${kind}] ${message}`);
    this.name = "ContractError";
    this.kind = kind;
  }
}

export function isFiniteNumber(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

export function isPositiveFinite(value: number): boolean {
  return isFiniteNumber(value) && value > 0;
}

export function isNonNegativeFinite(value: number): boolean {
  return isFiniteNumber(value) && value >= 0;
}

export function isUnitInterval(value: number): boolean {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

export function isNonEmptyRect(rect: {
  width: number;
  height: number;
}): boolean {
  return isPositiveFinite(rect.width) && isPositiveFinite(rect.height);
}

export function requires(
  condition: boolean,
  message: string
): asserts condition {
  if (!CONTRACTS_ENABLED || condition) return;
  throw new ContractError("requires", message);
}

export function ensures(
  condition: boolean,
  message: string
): asserts condition {
  if (!CONTRACTS_ENABLED || condition) return;
  throw new ContractError("ensures", message);
}

export function invariant(
  condition: boolean,
  message: string
): asserts condition {
  if (!CONTRACTS_ENABLED || condition) return;
  throw new ContractError("invariant", message);
}
