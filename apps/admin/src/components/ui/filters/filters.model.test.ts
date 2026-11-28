import { describe, expect, it } from "vitest";

import { isFilterRule, operatorValueArity, ruleValueCount } from "./filters.model";
import { applyRule, deepEqual, isRuleEmpty, removeRule, upsertRule } from "./filters.state";

/**
 * The model and the pure state helpers are the whole contract the panel rests on: every control
 * commits through `applyRule`, and the rail's counts read `ruleValueCount`. They are pure, so they
 * are worth pinning directly rather than through a rendered panel.
 */
describe("operator arity", () => {
    it("classifies each operator by the value it carries", () => {
        expect(operatorValueArity("eq")).toBe("scalar");
        expect(operatorValueArity("in")).toBe("array");
        expect(operatorValueArity("isTrue")).toBe("none");
    });
});

describe("ruleValueCount", () => {
    /** The rail badge counts *selections*, so a list contributes its length and a flag contributes 1. */
    it("counts a pick list by length and any single condition as one", () => {
        expect(ruleValueCount({ field: "brand", operator: "in", value: ["a", "b", "c"] })).toBe(3);
        expect(ruleValueCount({ field: "level", operator: "eq", value: "low" })).toBe(1);
        expect(ruleValueCount({ field: "onSale", operator: "isTrue" })).toBe(1);
        expect(ruleValueCount(undefined)).toBe(0);
    });
});

describe("isFilterRule", () => {
    it("accepts well-formed rules and rejects value shapes that contradict the operator", () => {
        expect(isFilterRule({ field: "type", operator: "in", value: ["simple"] })).toBe(true);
        expect(isFilterRule({ field: "onSale", operator: "isTrue" })).toBe(true);
        /** A unary predicate carrying a value is malformed — it would round-trip inconsistently. */
        expect(isFilterRule({ field: "onSale", operator: "isTrue", value: true })).toBe(false);
        expect(isFilterRule({ field: "type", operator: "in", value: "simple" })).toBe(false);
        expect(isFilterRule({ field: "type", operator: "nope", value: 1 })).toBe(false);
        expect(isFilterRule(null)).toBe(false);
    });
});

describe("isRuleEmpty", () => {
    /** "Empty" is what lets a cleared control remove its field instead of filtering on nothing. */
    it("treats an empty list or blank scalar as empty, but never a unary predicate", () => {
        expect(isRuleEmpty({ field: "brand", operator: "in", value: [] })).toBe(true);
        expect(isRuleEmpty({ field: "level", operator: "eq", value: "" })).toBe(true);
        expect(isRuleEmpty({ field: "brand", operator: "in", value: ["a"] })).toBe(false);
        expect(isRuleEmpty({ field: "onSale", operator: "isTrue" })).toBe(false);
    });
});

describe("rule list transitions", () => {
    it("upserts by field rather than appending duplicates", () => {
        const state = upsertRule([{ field: "type", operator: "in", value: ["simple"] }], {
            field: "type",
            operator: "in",
            value: ["variable"],
        });
        expect(state).toEqual([{ field: "type", operator: "in", value: ["variable"] }]);
    });

    it("preserves the position of a replaced field", () => {
        const state = upsertRule(
            [
                { field: "a", operator: "in", value: ["1"] },
                { field: "b", operator: "in", value: ["2"] },
            ],
            { field: "a", operator: "in", value: ["9"] },
        );
        expect(state.map((rule) => rule.field)).toEqual(["a", "b"]);
    });

    /** Emptying a control must drop the field, not leave a rule that matches everything. */
    it("drops the field when the committed rule is empty", () => {
        const state = applyRule([{ field: "brand", operator: "in", value: ["a"] }], {
            field: "brand",
            operator: "in",
            value: [],
        });
        expect(state).toEqual([]);
    });

    it("removes only the named field", () => {
        const state = removeRule(
            [
                { field: "a", operator: "in", value: ["1"] },
                { field: "b", operator: "in", value: ["2"] },
            ],
            "a",
        );
        expect(state).toEqual([{ field: "b", operator: "in", value: ["2"] }]);
    });
});

describe("deepEqual", () => {
    /** Drives `isDirty`, so an order-preserving structural compare is the whole requirement. */
    it("compares nested rule lists structurally", () => {
        expect(
            deepEqual([{ field: "a", operator: "in", value: ["1", "2"] }], [{ field: "a", operator: "in", value: ["1", "2"] }]),
        ).toBe(true);
        expect(deepEqual([{ field: "a", operator: "in", value: ["1"] }], [{ field: "a", operator: "in", value: ["2"] }])).toBe(
            false,
        );
        expect(deepEqual([{ field: "a", operator: "in", value: ["1"] }], [])).toBe(false);
    });
});
