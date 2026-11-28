/**
 * The serializable data model behind {@link Filters} — the operator vocabulary, the operator-tied
 * predicate, and the pure helpers the state engine builds on.
 *
 * Modelled on the Noctis filters model. There is deliberately **no render schema**: the panel is
 * composed from children, so this file holds only the state model. `FilterState` is the source of
 * truth — field ids and primitives, never option objects or React nodes — so it round-trips through
 * a URL and reads back without loss.
 */

/** A comparison a single rule applies. Its value arity is fixed by {@link Predicate}. */
export type Operator = "eq" | "neq" | "in" | "notIn" | "isTrue" | "isFalse" | "isEmpty" | "isNotEmpty";

/**
 * An operator paired with a value of the cardinality that operator implies — discriminated on
 * `operator`, so `in` carries a list and the unary predicates carry no `value` key at all.
 */
export type Predicate<T = unknown> =
    | { operator: "eq" | "neq"; value: T }
    | { operator: "in" | "notIn"; value: T[] }
    | { operator: "isTrue" | "isFalse" | "isEmpty" | "isNotEmpty" };

/** One leaf: a field bound to a predicate. */
export type FilterRule = { field: string } & Predicate;

/** The whole filter as a flat, implicitly AND-ed list of rules — the serializable source of truth. */
export type FilterState = FilterRule[];

/**
 * The value kind a facet commits. Each control implies its own type (a `CheckboxOptions` is
 * `multiSelect`, a `Boolean` is `boolean`), so a consumer never declares it twice.
 */
export type ValueType = "single" | "multiSelect" | "boolean";

/** Every operator as a runtime array — the source for the {@link isFilterRule} guard. */
export const OPERATORS = [
    "eq",
    "neq",
    "in",
    "notIn",
    "isTrue",
    "isFalse",
    "isEmpty",
    "isNotEmpty",
] as const satisfies readonly Operator[];

/** How many values an operator carries: one, a list, or none (a unary predicate). */
export type ValueArity = "scalar" | "array" | "none";

const ARITY_BY_OPERATOR: Record<Operator, ValueArity> = {
    eq: "scalar",
    neq: "scalar",
    in: "array",
    notIn: "array",
    isTrue: "none",
    isFalse: "none",
    isEmpty: "none",
    isNotEmpty: "none",
};

/** The value cardinality an operator implies — drives validation and the empty-value check. */
export function operatorValueArity(operator: Operator): ValueArity {
    return ARITY_BY_OPERATOR[operator];
}

/** The operator a fresh rule for each value type starts on. */
export const DEFAULT_OPERATOR: Record<ValueType, Operator> = {
    single: "eq",
    multiSelect: "in",
    boolean: "isTrue",
};

/** Whether a rule's operator carries a value (everything but the unary family). */
export function ruleHasValue(rule: FilterRule): boolean {
    return operatorValueArity(rule.operator) !== "none";
}

/**
 * How many selected values a rule contributes to a facet's "N selected" summary: the length of an
 * `in`/`notIn` pick list, but 1 for a single condition — a scalar or a unary predicate is one
 * filter, not the arity of its value.
 */
export function ruleValueCount(rule: FilterRule | undefined): number {
    if (rule === undefined) return 0;
    if (operatorValueArity(rule.operator) !== "array") return 1;
    const { value } = rule as { value?: unknown };
    return Array.isArray(value) ? value.length : 0;
}

/** A runtime guard: `x` is a well-formed {@link FilterRule} whose value shape matches its operator. */
export function isFilterRule(x: unknown): x is FilterRule {
    if (typeof x !== "object" || x === null) return false;
    const rule = x as Record<string, unknown>;
    if (typeof rule.field !== "string") return false;
    if (typeof rule.operator !== "string" || !(OPERATORS as readonly string[]).includes(rule.operator)) return false;
    switch (operatorValueArity(rule.operator as Operator)) {
        case "none":
            return !("value" in rule);
        case "array":
            return Array.isArray(rule.value);
        case "scalar":
            return "value" in rule;
    }
}

/** A fresh, empty filter state. Returns a new array each call so callers never share a reference. */
export function emptyState(): FilterState {
    return [];
}
