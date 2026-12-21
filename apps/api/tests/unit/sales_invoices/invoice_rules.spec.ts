import { test } from "@japa/runner";

import {
    createEffects,
    displayState,
    type InvoiceAction,
    type InvoiceEffects,
    type InvoiceRuleState,
    isExpired,
    SALES_INVOICE_RULE_ERRORS,
    type SalesInvoiceRuleError,
    sendBlocker,
    type SendReadiness,
    transition,
} from "#services/sales_invoices/invoice_rules";

/** The sales invoice state machine (`docs/invoices.md` §2.2) as decision tables. */

const NOW = new Date("2026-12-21T12:00:00Z");
const FUTURE = new Date("2026-12-23T12:00:00Z");
const PAST = new Date("2026-12-21T11:59:59Z");

const READY: SendReadiness = { lineCount: 2, grandTotal: 1_500_000, hasValidPhone: true, unavailableLines: 0 };

type Row = "draft" | "open" | "open+paying" | "open+settled" | "expired" | "expired+paying" | "paid" | "cancelled";

function state(row: Row, extra: Partial<InvoiceRuleState> = {}): InvoiceRuleState {
    const base: InvoiceRuleState = {
        status: "open",
        kind: "proforma",
        version: 3,
        expiresAt: FUTURE,
        proformaNumber: 1024,
        invoiceNumber: null,
        requiresAddress: false,
        hasAddress: false,
    };
    const byRow: Record<Row, Partial<InvoiceRuleState>> = {
        draft: { status: "draft", version: 1, expiresAt: null },
        open: {},
        "open+paying": {},
        "open+settled": { settled: true, expiresAt: PAST },
        expired: { expiresAt: PAST },
        "expired+paying": { expiresAt: PAST },
        paid: { status: "paid", kind: "invoice", invoiceNumber: 1007, hasAddress: true },
        cancelled: { status: "cancelled" },
    };
    return { ...base, ...byRow[row], ...extra };
}

const paying = (row: Row) => row.endsWith("+paying");

const ACTIONS = {
    save: { type: "save", contentChanged: true, kind: "proforma", expectedVersion: 3 },
    send: { type: "send", readiness: READY },
    delete: { type: "delete" },
    renew: { type: "renew" },
    rotate_link: { type: "rotate_link" },
    cancel: { type: "cancel" },
    check_payment: { type: "check_payment" },
    add_address: { type: "add_address" },
    pay_start: { type: "pay_start", expectedVersion: 3, grandTotal: 1_500_000, sameKeyAsLiveAttempt: false },
    payment_verified: { type: "payment_verified" },
    duplicate: { type: "duplicate" },
} as const satisfies Record<string, InvoiceAction>;

type ActionName = keyof typeof ACTIONS;

/** `"ok"` or the refusal, for every stored/derived state × action. */
const TABLE: Record<Row, Record<ActionName, "ok" | SalesInvoiceRuleError>> = {
    draft: {
        save: "ok",
        send: "ok",
        delete: "ok",
        renew: "E_SALES_INVOICE_NOT_OPEN",
        rotate_link: "E_SALES_INVOICE_NOT_OPEN",
        cancel: "E_SALES_INVOICE_NOT_OPEN",
        check_payment: "E_SALES_INVOICE_NOT_PAYING",
        add_address: "E_SALES_INVOICE_NOT_PAYABLE",
        pay_start: "E_SALES_INVOICE_NOT_PAYABLE",
        payment_verified: "E_SALES_INVOICE_LOCKED",
        duplicate: "ok",
    },
    open: {
        save: "ok",
        send: "ok",
        delete: "E_SALES_INVOICE_NOT_DRAFT",
        renew: "ok",
        rotate_link: "ok",
        cancel: "ok",
        check_payment: "E_SALES_INVOICE_NOT_PAYING",
        add_address: "ok",
        pay_start: "ok",
        payment_verified: "ok",
        duplicate: "ok",
    },
    "open+paying": {
        save: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        send: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        delete: "E_SALES_INVOICE_NOT_DRAFT",
        renew: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        rotate_link: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        cancel: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        check_payment: "ok",
        add_address: "ok",
        pay_start: "E_SALES_INVOICE_PAYMENT_PENDING",
        payment_verified: "ok",
        duplicate: "ok",
    },
    /** Paid at the gateway, not marked paid yet: locked like a paid document. */
    "open+settled": {
        save: "E_SALES_INVOICE_LOCKED",
        send: "E_SALES_INVOICE_LOCKED",
        delete: "E_SALES_INVOICE_NOT_DRAFT",
        renew: "E_SALES_INVOICE_LOCKED",
        rotate_link: "E_SALES_INVOICE_LOCKED",
        cancel: "E_SALES_INVOICE_LOCKED",
        check_payment: "E_SALES_INVOICE_LOCKED",
        add_address: "E_SALES_INVOICE_NOT_PAYABLE",
        pay_start: "E_SALES_INVOICE_PAID",
        payment_verified: "ok",
        duplicate: "ok",
    },
    expired: {
        save: "ok",
        send: "E_SALES_INVOICE_NOT_SENDABLE",
        delete: "E_SALES_INVOICE_NOT_DRAFT",
        renew: "ok",
        rotate_link: "ok",
        cancel: "ok",
        check_payment: "E_SALES_INVOICE_NOT_PAYING",
        add_address: "E_SALES_INVOICE_NOT_PAYABLE",
        pay_start: "E_SALES_INVOICE_EXPIRED",
        payment_verified: "ok",
        duplicate: "ok",
    },
    "expired+paying": {
        save: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        send: "E_SALES_INVOICE_NOT_SENDABLE",
        delete: "E_SALES_INVOICE_NOT_DRAFT",
        renew: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        rotate_link: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        cancel: "E_SALES_INVOICE_PAYMENT_IN_PROGRESS",
        check_payment: "ok",
        add_address: "E_SALES_INVOICE_NOT_PAYABLE",
        pay_start: "E_SALES_INVOICE_PAYMENT_PENDING",
        payment_verified: "ok",
        duplicate: "ok",
    },
    paid: {
        save: "E_SALES_INVOICE_LOCKED",
        send: "E_SALES_INVOICE_NOT_SENDABLE",
        delete: "E_SALES_INVOICE_NOT_DRAFT",
        renew: "E_SALES_INVOICE_LOCKED",
        rotate_link: "E_SALES_INVOICE_LOCKED",
        cancel: "E_SALES_INVOICE_LOCKED",
        check_payment: "E_SALES_INVOICE_LOCKED",
        add_address: "E_SALES_INVOICE_NOT_PAYABLE",
        pay_start: "E_SALES_INVOICE_PAID",
        payment_verified: "ok",
        duplicate: "ok",
    },
    cancelled: {
        save: "E_SALES_INVOICE_LOCKED",
        send: "E_SALES_INVOICE_NOT_SENDABLE",
        delete: "E_SALES_INVOICE_NOT_DRAFT",
        renew: "E_SALES_INVOICE_LOCKED",
        rotate_link: "E_SALES_INVOICE_LOCKED",
        cancel: "E_SALES_INVOICE_LOCKED",
        check_payment: "E_SALES_INVOICE_LOCKED",
        add_address: "E_SALES_INVOICE_NOT_PAYABLE",
        pay_start: "E_SALES_INVOICE_NOT_PAYABLE",
        payment_verified: "E_SALES_INVOICE_LOCKED",
        duplicate: "ok",
    },
};

function effectsOf(row: Row, action: InvoiceAction, extra: Partial<InvoiceRuleState> = {}): InvoiceEffects {
    const result = transition(state(row, extra), action, NOW, paying(row));
    if (!result.ok) throw new Error(`expected ok, got ${result.error}`);
    return result.effects;
}

function errorOf(row: Row, action: InvoiceAction, extra: Partial<InvoiceRuleState> = {}): SalesInvoiceRuleError | "ok" {
    const result = transition(state(row, extra), action, NOW, paying(row));
    return result.ok ? "ok" : result.error;
}

test.group("sales invoice rules: transition table", () => {
    const cases = Object.entries(TABLE).flatMap(([row, actions]) =>
        Object.entries(actions).map(([action, expected]) => ({ row: row as Row, action: action as ActionName, expected })),
    );

    test("{row} → {action} = {expected}")
        .with(cases)
        .run(({ assert }, { row, action, expected }) => {
            assert.equal(errorOf(row, ACTIONS[action]), expected);
        });

    test("every refusal the table can answer has an HTTP status", ({ assert }) => {
        for (const actions of Object.values(TABLE)) {
            for (const expected of Object.values(actions)) {
                if (expected !== "ok") assert.properties(SALES_INVOICE_RULE_ERRORS, [expected]);
            }
        }
        assert.equal(SALES_INVOICE_RULE_ERRORS.E_SALES_INVOICE_EXPIRED, 410);
        assert.equal(SALES_INVOICE_RULE_ERRORS.E_SALES_INVOICE_EMPTY, 422);
        assert.equal(SALES_INVOICE_RULE_ERRORS.E_SALES_INVOICE_LOCKED, 409);
    });
});

test.group("sales invoice rules: effects", () => {
    test("create: a proforma gets its number at once, a direct invoice none yet", ({ assert }) => {
        const proforma = createEffects("proforma");
        assert.equal(proforma.to, "draft");
        assert.isTrue(proforma.allocateProformaNumber);
        assert.isFalse(proforma.allocateInvoiceNumber);
        assert.deepEqual(proforma.events, ["created"]);
        assert.isFalse(createEffects("invoice").allocateProformaNumber);
    });

    test("draft save overwrites: no version bump, no event, resolves the customer", ({ assert }) => {
        const effects = effectsOf("draft", ACTIONS.save);
        assert.equal(effects.to, "draft");
        assert.isFalse(effects.bumpVersion);
        assert.deepEqual(effects.events, []);
        assert.isTrue(effects.resolveCustomer);
        assert.isTrue(effects.changed);
        assert.isFalse(effectsOf("draft", { ...ACTIONS.save, contentChanged: false }).changed);
    });

    test("draft kind change: allowed; to proforma allocates a number only when it has none", ({ assert }) => {
        const toInvoice = effectsOf("draft", { ...ACTIONS.save, kind: "invoice" });
        assert.equal(toInvoice.kind, "invoice");
        assert.isFalse(toInvoice.allocateProformaNumber);
        assert.deepEqual(toInvoice.events, ["kind_changed"]);

        const back = effectsOf("draft", ACTIONS.save, { kind: "invoice", proformaNumber: null });
        assert.equal(back.kind, "proforma");
        assert.isTrue(back.allocateProformaNumber);

        const kept = effectsOf("draft", ACTIONS.save, { kind: "invoice", proformaNumber: 1024 });
        assert.isFalse(kept.allocateProformaNumber);
    });

    test("open save bumps the version and writes one updated event; same content is a no-op", ({ assert }) => {
        const effects = effectsOf("open", ACTIONS.save);
        assert.isTrue(effects.bumpVersion);
        assert.isTrue(effects.snapshotSeller);
        assert.deepEqual(effects.events, ["updated"]);

        const same = effectsOf("open", { ...ACTIONS.save, contentChanged: false });
        assert.isFalse(same.changed);
        assert.isFalse(same.bumpVersion);
        assert.deepEqual(same.events, []);
    });

    test("open save: kind is locked and a stale version conflicts", ({ assert }) => {
        assert.equal(errorOf("open", { ...ACTIONS.save, kind: "invoice" }), "E_SALES_INVOICE_KIND_LOCKED");
        assert.equal(errorOf("open", { ...ACTIONS.save, expectedVersion: 2 }), "E_SALES_INVOICE_VERSION_CONFLICT");
        assert.equal(errorOf("open", { ...ACTIONS.save, expectedVersion: null }), "ok");
        assert.equal(errorOf("expired", ACTIONS.save), "ok", "an expired document can still be corrected");
    });

    test("first send mints the link, starts the window and numbers only a direct invoice", ({ assert }) => {
        const proforma = effectsOf("draft", ACTIONS.send);
        assert.equal(proforma.to, "open");
        assert.isTrue(proforma.mintToken);
        assert.isTrue(proforma.startWindow);
        assert.isTrue(proforma.snapshotSeller);
        assert.isTrue(proforma.resolveCustomer);
        assert.isFalse(proforma.allocateInvoiceNumber);
        assert.deepEqual(proforma.events, ["sent"]);

        const invoice = effectsOf("draft", ACTIONS.send, { kind: "invoice", proformaNumber: null });
        assert.isTrue(invoice.allocateInvoiceNumber);
    });

    test("resend keeps the link and the window", ({ assert }) => {
        const effects = effectsOf("open", ACTIONS.send);
        assert.isFalse(effects.mintToken);
        assert.isFalse(effects.startWindow);
        assert.deepEqual(effects.events, ["resent"]);
    });

    test("first send refusals, in the editor's order", ({ assert }) => {
        assert.isNull(sendBlocker(READY));
        assert.equal(sendBlocker({ ...READY, hasValidPhone: false, lineCount: 0 }), "E_SALES_INVOICE_PHONE_REQUIRED");
        assert.equal(sendBlocker({ ...READY, lineCount: 0, grandTotal: 0 }), "E_SALES_INVOICE_EMPTY");
        assert.equal(sendBlocker({ ...READY, grandTotal: 0 }), "E_SALES_INVOICE_TOTAL_ZERO");
        assert.equal(sendBlocker({ ...READY, unavailableLines: 1 }), "E_SALES_INVOICE_LINE_UNAVAILABLE");
        assert.equal(errorOf("draft", { type: "send", readiness: { ...READY, lineCount: 0 } }), "E_SALES_INVOICE_EMPTY");
    });

    test("renew starts a new window and keeps the token; rotate mints a new one", ({ assert }) => {
        const renew = effectsOf("expired", ACTIONS.renew);
        assert.isTrue(renew.startWindow);
        assert.isFalse(renew.mintToken);
        assert.deepEqual(renew.events, ["renewed"]);

        const rotate = effectsOf("open", ACTIONS.rotate_link);
        assert.isTrue(rotate.mintToken);
        assert.isFalse(rotate.startWindow);
        assert.deepEqual(rotate.events, ["link_rotated"]);
    });

    test("cancel moves to cancelled", ({ assert }) => {
        const effects = effectsOf("open", ACTIONS.cancel);
        assert.equal(effects.to, "cancelled");
        assert.deepEqual(effects.events, ["cancelled"]);
    });

    test("pay start: the refusals of §4.4 in order, and a same-key replay while paying", ({ assert }) => {
        const pay = ACTIONS.pay_start;
        assert.equal(errorOf("open", { ...pay, expectedVersion: 2 }), "E_SALES_INVOICE_CHANGED");
        assert.equal(errorOf("expired", { ...pay, expectedVersion: 2 }), "E_SALES_INVOICE_EXPIRED", "expiry before version");
        assert.equal(
            errorOf("open", { ...pay, expectedVersion: 2 }, { requiresAddress: true }),
            "E_SALES_INVOICE_CHANGED",
            "version before address",
        );
        assert.equal(errorOf("open", { ...pay, grandTotal: 0 }), "E_SALES_INVOICE_TOTAL_ZERO");

        const started = effectsOf("open", pay);
        assert.deepEqual(started.events, ["pay_started"]);
        assert.isFalse(started.replayAttempt);

        const replay = effectsOf("open+paying", { ...pay, sameKeyAsLiveAttempt: true });
        assert.isTrue(replay.replayAttempt);
        assert.isFalse(replay.changed);
        assert.isTrue(effectsOf("expired+paying", { ...pay, sameKeyAsLiveAttempt: true }).replayAttempt);
    });

    test("pay start needs the address when shipping needs one", ({ assert }) => {
        const pay = ACTIONS.pay_start;
        assert.equal(errorOf("open", pay, { requiresAddress: true, hasAddress: false }), "E_SALES_INVOICE_ADDRESS_REQUIRED");
        assert.equal(errorOf("open", pay, { requiresAddress: true, hasAddress: true }), "ok");
        assert.equal(errorOf("open", pay, { requiresAddress: false, hasAddress: false }), "ok");
        assert.equal(
            errorOf("open", { ...pay, grandTotal: 0 }, { requiresAddress: true, hasAddress: false }),
            "E_SALES_INVOICE_ADDRESS_REQUIRED",
            "address before total",
        );
    });

    test("address: filled once, never on an expired document", ({ assert }) => {
        assert.deepEqual(effectsOf("open", ACTIONS.add_address).events, ["address_added"]);
        assert.isFalse(effectsOf("open", ACTIONS.add_address).bumpVersion, "the customer's address does not bump the version");
        assert.equal(errorOf("open", ACTIONS.add_address, { hasAddress: true }), "E_SALES_INVOICE_ADDRESS_LOCKED");
    });

    test("payment verified: a proforma converts to an invoice and gets its number once", ({ assert }) => {
        const converted = effectsOf("open", ACTIONS.payment_verified);
        assert.equal(converted.to, "paid");
        assert.equal(converted.kind, "invoice");
        assert.isTrue(converted.allocateInvoiceNumber);
        assert.isTrue(converted.freezeSeller);
        assert.isTrue(converted.clearPayLock);
        assert.deepEqual(converted.events, ["paid", "converted"]);

        const direct = effectsOf("open", ACTIONS.payment_verified, { kind: "invoice", invoiceNumber: 1007 });
        assert.isFalse(direct.allocateInvoiceNumber);
        assert.deepEqual(direct.events, ["paid"]);

        const again = effectsOf("paid", ACTIONS.payment_verified);
        assert.isFalse(again.changed, "a repeated paid callback writes nothing");
        assert.deepEqual(again.events, []);
    });

    test("duplicate makes a new draft from any state", ({ assert }) => {
        const effects = effectsOf("paid", ACTIONS.duplicate);
        assert.equal(effects.to, "draft");
        assert.deepEqual(effects.events, ["duplicated_from"]);
    });
});

test.group("sales invoice rules: display state", () => {
    test("stored states pass through; open splits into open, expired and paying", ({ assert }) => {
        assert.equal(displayState({ status: "draft", expiresAt: null }, NOW, false), "draft");
        assert.equal(displayState({ status: "paid", expiresAt: PAST }, NOW, false), "paid");
        assert.equal(displayState({ status: "cancelled", expiresAt: FUTURE }, NOW, false), "cancelled");
        assert.equal(displayState({ status: "open", expiresAt: FUTURE }, NOW, false), "open");
        assert.equal(displayState({ status: "open", expiresAt: PAST }, NOW, false), "expired");
        assert.equal(displayState({ status: "open", expiresAt: PAST }, NOW, true), "paying", "paying wins over expiry");
        assert.equal(displayState({ status: "open", expiresAt: FUTURE }, NOW, true), "paying");
    });

    test("expiry is inclusive at the instant and never for a draft", ({ assert }) => {
        assert.isTrue(isExpired(NOW, NOW));
        assert.isFalse(isExpired(new Date(NOW.getTime() + 1), NOW));
        assert.isFalse(isExpired(null, NOW));
    });
});
