import { describe, expect, it } from "vitest";

import {
    aiNoteText,
    approvePurpose,
    approverReason,
    diffRows,
    isDeniable,
    knownValue,
    PLAN_ID_RE,
    planStatusTone,
    sameValue,
    valueKind,
} from "./plan-model";

describe("valueKind", () => {
    it("reads money from the field name, not the value", () => {
        expect(valueKind("regular_price", 1_200_000)).toBe("money");
        expect(valueKind("effective_price", "500000")).toBe("money");
        expect(valueKind("coupon_max_fixed_rial", 10)).toBe("money");
        expect(valueKind("amount_percent", 20)).toBe("number");
        expect(valueKind("stock_quantity", 5)).toBe("number");
    });

    it("tells dates, flags, lists, text and blanks apart", () => {
        expect(valueKind("sale_starts_at", "2026-12-08T10:00:00.000Z")).toBe("date");
        expect(valueKind("day", "2026-12-08")).toBe("date");
        expect(valueKind("is_active", false)).toBe("bool");
        expect(valueKind("category_ids", [3, 1])).toBe("list");
        expect(valueKind("status", "publish")).toBe("text");
        expect(valueKind("sale_price", null)).toBe("empty");
        expect(valueKind("name", "")).toBe("empty");
        expect(valueKind("windows", { a: 1 })).toBe("object");
    });
});

describe("sameValue", () => {
    it("treats id lists as sets and null like a missing value", () => {
        expect(sameValue([1, 2, 3], [3, 1, 2])).toBe(true);
        expect(sameValue([1, 2], [1, 2, 3])).toBe(false);
        expect(sameValue(null, undefined)).toBe(true);
        expect(sameValue(0, null)).toBe(false);
        expect(sameValue({ a: 1 }, { a: 1 })).toBe(true);
    });
});

describe("diffRows", () => {
    it("lists after-fields first, before-only fields next and the effective price last", () => {
        const rows = diffRows({
            before: { effective_price: 100, regular_price: 100, status: "publish", category_ids: [1, 2] },
            after: { effective_price: 80, regular_price: 80, category_ids: [2, 1] },
        });
        expect(rows.map((row) => row.field)).toEqual(["regular_price", "category_ids", "status", "effective_price"]);
        expect(rows.find((row) => row.field === "category_ids")?.changed).toBe(false);
        expect(rows.find((row) => row.field === "status")).toEqual({
            field: "status",
            before: "publish",
            after: undefined,
            changed: true,
        });
        expect(rows.at(-1)).toEqual({ field: "effective_price", before: 100, after: 80, changed: true });
    });

    it("shows a delete as the stored row against `deleted`", () => {
        const rows = diffRows({ before: { name: "Tehran" }, after: { deleted: true } });
        expect(rows).toEqual([
            { field: "deleted", before: undefined, after: true, changed: true },
            { field: "name", before: "Tehran", after: undefined, changed: true },
        ]);
    });
});

describe("approverReason (docs/mcp.md §7.3)", () => {
    const base = { status: "awaiting_approval" as const, canApprove: false, selfApprove: false, isRequester: false };

    it("says the API's yes first", () => {
        expect(approverReason({ ...base, canApprove: true, role: "owner", canManage: true, isRequester: true })).toBe("you");
    });

    it("tells staff an admin or the owner approves", () => {
        expect(approverReason({ ...base, role: "staff", canManage: false, isRequester: true })).toBe("needsManager");
    });

    it("tells an admin their own plan waits for the owner unless self-approval is on", () => {
        expect(approverReason({ ...base, role: "admin", canManage: true, isRequester: true })).toBe("ownerOnly");
        expect(approverReason({ ...base, role: "admin", canManage: true, isRequester: true, selfApprove: true })).toBe(
            "notAllowed",
        );
    });

    it("has nothing to decide once the plan left awaiting_approval", () => {
        expect(approverReason({ ...base, status: "approved", canApprove: true, role: "owner", canManage: true })).toBe("closed");
        expect(approverReason({ ...base, status: "expired", role: "staff", canManage: false })).toBe("closed");
    });
});

describe("plan helpers", () => {
    it("binds the re-auth to the plan", () => {
        expect(approvePurpose("mpl_abcdefghijklmnopqrstuv")).toBe("ai.approve:mpl_abcdefghijklmnopqrstuv");
        expect(PLAN_ID_RE.test("mpl_abcdefghijklmnopqrstuv")).toBe(true);
        expect(PLAN_ID_RE.test("mpl_short")).toBe(false);
    });

    it("lets an approved, unclaimed plan still be denied", () => {
        expect(isDeniable("approved")).toBe(true);
        expect(isDeniable("applying")).toBe(false);
    });

    it("maps each status to one tone", () => {
        expect(planStatusTone("awaiting_approval")).toBe("warning");
        expect(planStatusTone("applied")).toBe("success");
        expect(planStatusTone("failed")).toBe("danger");
    });
});

describe("aiNoteText", () => {
    it("drops bidi overrides and isolates so the note cannot reorder what the approver reads", () => {
        expect(aiNoteText("\u202Eقیمت ۲۰٪ کم\u202C شود")).toBe("قیمت ۲۰٪ کم شود");
        expect(aiNoteText("a\u2066b\u2069c\u202Ad")).toBe("abcd");
    });

    it("keeps Persian joiners and marks, and reads a blank note as none", () => {
        expect(aiNoteText("می\u200Cشود\u200F")).toBe("می\u200Cشود\u200F");
        expect(aiNoteText("  \u202E ")).toBeNull();
        expect(aiNoteText(null)).toBeNull();
    });
});

describe("knownValue", () => {
    it("labels a status or discount type the page knows, per field", () => {
        expect(knownValue("status", "publish")).toBe("status.publish");
        expect(knownValue("status", "archived")).toBe("status.archived");
        expect(knownValue("discount_type", "fixed_cart")).toBe("discount_type.fixed_cart");
    });

    it("prints anything else as the API sent it", () => {
        expect(knownValue("status", "future")).toBeNull();
        expect(knownValue("name", "draft")).toBeNull();
        expect(knownValue("status", 1)).toBeNull();
        expect(knownValue("toString", "draft")).toBeNull();
    });
});
