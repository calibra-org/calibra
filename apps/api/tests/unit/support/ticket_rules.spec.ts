import { test } from "@japa/runner";

import {
    bodyProblem,
    buildSearchText,
    bumpPriority,
    csatChangeable,
    deriveSubject,
    isOurTurn,
    normalizeTags,
    parseTicketNumber,
    plainTextOf,
    priorityForImpact,
    priorityRank,
    renderMacro,
    shopStatusOf,
    shouldAutoClose,
    SUPPORT_LIMITS,
    TICKET_STATUSES,
    type TicketEvent,
    type TicketState,
    type TicketStatus,
    TicketTransitionError,
    transition,
    transitionErrorToException,
} from "#services/support/ticket_rules";

/** The support ticket state machine and rules (`docs/support.md` §4) as decision tables. */

function state(status: TicketStatus, extra: Partial<TicketState> = {}): TicketState {
    return { status, firstRespondedAt: null, nextResponseDueAt: null, solvedAt: null, ...extra };
}

const ANSWERED = { firstRespondedAt: new Date("2026-07-04T08:00:00Z") };

test.group("Support rules | vocabulary", () => {
    test("impact maps to priority", ({ assert }) => {
        assert.equal(priorityForImpact("shop_down"), "urgent");
        assert.equal(priorityForImpact("feature_broken"), "high");
        assert.equal(priorityForImpact("workaround"), "normal");
        assert.equal(priorityForImpact("question"), "low");
    });

    test("escalation bumps one step and stops at urgent; rank sorts urgent first", ({ assert }) => {
        assert.equal(bumpPriority("low"), "normal");
        assert.equal(bumpPriority("normal"), "high");
        assert.equal(bumpPriority("high"), "urgent");
        assert.equal(bumpPriority("urgent"), "urgent");
        assert.isBelow(priorityRank("urgent"), priorityRank("low"));
    });

    test("the shop sees five labels", ({ assert }) => {
        assert.deepEqual(
            TICKET_STATUSES.map((s) => shopStatusOf(s)),
            ["awaiting_support", "awaiting_support", "in_progress", "awaiting_you", "solved", "closed"],
        );
        assert.deepEqual(
            TICKET_STATUSES.filter((s) => isOurTurn(s)),
            ["new", "open", "on_hold"],
        );
    });
});

test.group("Support rules | transitions", () => {
    const table: Array<[TicketStatus, TicketEvent, TicketStatus]> = [
        ["new", { kind: "operator_touch" }, "open"],
        ["open", { kind: "operator_touch" }, "open"],
        ["on_hold", { kind: "operator_touch" }, "on_hold"],
        ["new", { kind: "operator_reply" }, "awaiting_customer"],
        ["new", { kind: "operator_reply", thenStatus: "solved" }, "solved"],
        ["open", { kind: "operator_reply", thenStatus: "on_hold" }, "on_hold"],
        ["solved", { kind: "operator_reply", thenStatus: "open" }, "open"],
        ["new", { kind: "member_reply" }, "new"],
        ["open", { kind: "member_reply" }, "open"],
        ["awaiting_customer", { kind: "member_reply" }, "open"],
        ["on_hold", { kind: "member_reply" }, "open"],
        ["solved", { kind: "member_reply" }, "open"],
        ["open", { kind: "set_status", to: "on_hold" }, "on_hold"],
        ["solved", { kind: "set_status", to: "open" }, "open"],
        ["awaiting_customer", { kind: "member_solve" }, "solved"],
        ["new", { kind: "member_solve" }, "solved"],
        ["awaiting_customer", { kind: "auto_solve" }, "solved"],
        ["solved", { kind: "auto_close" }, "closed"],
        ["open", { kind: "merge" }, "closed"],
        ["solved", { kind: "merge" }, "closed"],
        ["on_hold", { kind: "incident_resolved" }, "solved"],
    ];
    for (const [from, event, to] of table) {
        test(`${from} + ${event.kind}${"thenStatus" in event && event.thenStatus ? `(${event.thenStatus})` : ""}${"to" in event ? `(${event.to})` : ""} → ${to}`, ({
            assert,
        }) => {
            const result = transition(state(from, ANSWERED), event);
            assert.equal(result.to, to);
            assert.equal(result.changed, from !== to);
        });
    }

    test("closed is terminal for every event (E_TICKET_CLOSED)", ({ assert }) => {
        const events: TicketEvent[] = [
            { kind: "member_reply" },
            { kind: "operator_reply" },
            { kind: "operator_touch" },
            { kind: "set_status", to: "open" },
            { kind: "member_solve" },
            { kind: "auto_close" },
            { kind: "merge" },
        ];
        for (const event of events) {
            try {
                transition(state("closed"), event);
                assert.fail(`${event.kind} was allowed on a closed ticket`);
            } catch (error) {
                assert.instanceOf(error, TicketTransitionError);
                assert.equal((error as TicketTransitionError).code, "E_TICKET_CLOSED");
            }
        }
    });

    test("refused moves are E_TICKET_TRANSITION", ({ assert }) => {
        const refused: Array<[TicketStatus, TicketEvent]> = [
            ["open", { kind: "set_status", to: "new" }],
            ["open", { kind: "set_status", to: "closed" }],
            ["open", { kind: "operator_reply", thenStatus: "closed" }],
            ["open", { kind: "operator_reply", thenStatus: "new" }],
            ["open", { kind: "auto_solve" }],
            ["open", { kind: "auto_close" }],
            ["awaiting_customer", { kind: "auto_close" }],
        ];
        for (const [from, event] of refused) {
            assert.throws(() => transition(state(from), event), /E_TICKET_TRANSITION/, `${from} + ${event.kind}`);
        }
    });

    test("the first public operator reply stamps the first response; later ones don't", ({ assert }) => {
        assert.isTrue(transition(state("new"), { kind: "operator_reply" }).effects.firstResponse);
        assert.isFalse(transition(state("open", ANSWERED), { kind: "operator_reply" }).effects.firstResponse);
        assert.isFalse(transition(state("new"), { kind: "operator_touch" }).effects.firstResponse);
    });

    test("entering and leaving awaiting_customer pauses and resumes the SLA", ({ assert }) => {
        const enter = transition(state("open", ANSWERED), { kind: "operator_reply" }).effects;
        assert.isTrue(enter.pauseSla);
        assert.isFalse(enter.resumeSla);
        const leave = transition(state("awaiting_customer", ANSWERED), { kind: "member_reply" }).effects;
        assert.isTrue(leave.resumeSla);
        assert.isFalse(leave.pauseSla);
        const stay = transition(state("awaiting_customer", ANSWERED), { kind: "operator_reply" }).effects;
        assert.isFalse(stay.pauseSla);
        assert.isFalse(stay.resumeSla);
    });

    test("a member reply starts the next-response clock only when our turn is idle", ({ assert }) => {
        assert.isFalse(
            transition(state("new"), { kind: "member_reply" }).effects.startNextResponse,
            "first response still pending",
        );
        assert.isTrue(transition(state("open", ANSWERED), { kind: "member_reply" }).effects.startNextResponse);
        assert.isFalse(
            transition(state("open", { ...ANSWERED, nextResponseDueAt: new Date() }), { kind: "member_reply" }).effects
                .startNextResponse,
            "already waiting on us",
        );
        assert.isTrue(
            transition(state("awaiting_customer", { ...ANSWERED, nextResponseDueAt: new Date() }), { kind: "member_reply" })
                .effects.startNextResponse,
        );
        assert.isTrue(
            transition(state("open", { ...ANSWERED, nextResponseDueAt: new Date() }), { kind: "operator_reply" }).effects
                .clearNextResponse,
        );
    });

    test("a member reply on solved reopens; any move out of solved reactivates the targets", ({ assert }) => {
        const member = transition(state("solved", ANSWERED), { kind: "member_reply" }).effects;
        assert.isTrue(member.reopen);
        assert.isTrue(member.reactivate);
        const operator = transition(state("solved", ANSWERED), { kind: "set_status", to: "open" }).effects;
        assert.isFalse(operator.reopen);
        assert.isTrue(operator.reactivate);
        assert.isFalse(transition(state("solved"), { kind: "auto_close" }).effects.reactivate);
    });

    test("solving fulfils, closing closes", ({ assert }) => {
        assert.isTrue(transition(state("open"), { kind: "member_solve" }).effects.fulfil);
        assert.isFalse(transition(state("solved"), { kind: "member_solve" }).effects.fulfil);
        assert.isTrue(transition(state("solved"), { kind: "auto_close" }).effects.close);
        assert.isTrue(transition(state("open"), { kind: "merge" }).effects.close);
    });

    test("transition errors map to their HTTP refusals", ({ assert }) => {
        const closed = transitionErrorToException(
            null,
            new TicketTransitionError("E_TICKET_CLOSED", "closed", "member_reply"),
            7,
        );
        assert.equal(closed.code, "E_TICKET_CLOSED");
        assert.equal(closed.status, 409);
        assert.deepEqual(closed.meta, { ticket_id: 7 });
        const refused = transitionErrorToException(null, new TicketTransitionError("E_TICKET_TRANSITION", "open", "auto_close"));
        assert.equal(refused.code, "E_TICKET_TRANSITION");
        assert.equal(refused.status, 422);
    });
});

test.group("Support rules | lifecycle windows", () => {
    test("solved tickets close after 5 calendar days", ({ assert }) => {
        const solved = new Date("2026-07-01T10:00:00Z");
        assert.isFalse(shouldAutoClose(solved, new Date("2026-07-06T09:59:59Z")));
        assert.isTrue(shouldAutoClose(solved, new Date("2026-07-06T10:00:00Z")));
    });

    test("CSAT can be changed for 10 days", ({ assert }) => {
        const at = new Date("2026-07-01T10:00:00Z");
        assert.isTrue(csatChangeable(at, new Date("2026-07-11T10:00:00Z")));
        assert.isFalse(csatChangeable(at, new Date("2026-07-11T10:00:01Z")));
    });
});

test.group("Support rules | text", () => {
    test("plainTextOf strips light-markdown markers", ({ assert }) => {
        assert.equal(plainTextOf("**مهم** `code`\n- یک\n2. دو\n```\nx\n```"), "مهم code\nیک\nدو\n\nx");
        assert.equal(plainTextOf("> نقل **قول**\n>> دوم"), "نقل قول\nدوم");
        assert.equal(plainTextOf("- \u200eone\n    - two\n\u200fسه"), "one\ntwo\nسه");
    });

    test("deriveSubject takes the first sentence, capped at 80 characters on a word", ({ assert }) => {
        assert.equal(deriveSubject("درگاه پرداخت کار نمی‌کند. از دیروز مشتری‌ها خطا می‌گیرند"), "درگاه پرداخت کار نمی‌کند");
        assert.equal(deriveSubject("**سفارش ۱۰۴۲** ثبت نشد؟ لطفا بررسی کنید"), "سفارش ۱۰۴۲ ثبت نشد");
        const long = Array.from({ length: 30 }, (_, i) => `کلمه${i}`).join(" ");
        const subject = deriveSubject(long);
        assert.isAtMost([...subject].length, SUPPORT_LIMITS.subjectMax);
        assert.isTrue(subject.endsWith("…"));
        assert.notInclude(subject, " …");
    });

    test("bodyProblem", ({ assert }) => {
        assert.equal(bodyProblem("   "), "empty");
        assert.equal(bodyProblem("** **"), null);
        assert.equal(bodyProblem("کوتاه", { min: SUPPORT_LIMITS.bodyMin }), "too_short");
        assert.equal(bodyProblem("x".repeat(SUPPORT_LIMITS.bodyMax + 1)), "too_long");
        assert.equal(bodyProblem("a\n".repeat(SUPPORT_LIMITS.bodyMaxNewlines + 1)), "too_many_lines");
        assert.isNull(bodyProblem("سفارش من ثبت نمی‌شود", { min: SUPPORT_LIMITS.bodyMin }));
    });

    test("search text is folded and carries the number", ({ assert }) => {
        const text = buildSearchText({ number: 1042, subject: "مشكل در كيف پول", bodies: ["**پرداخت** ناموفق ۱۲۳"] });
        assert.include(text, "#1042");
        assert.include(text, "مشکل در کیف پول");
        assert.include(text, "پرداخت ناموفق 123");
    });

    test("parseTicketNumber reads #n in either digit set", ({ assert }) => {
        assert.equal(parseTicketNumber("#1234"), 1234);
        assert.equal(parseTicketNumber("۱۲۳۴"), 1234);
        assert.equal(parseTicketNumber(" #۰۷ "), 7);
        assert.isNull(parseTicketNumber("#0"));
        assert.isNull(parseTicketNumber("order 12"));
        assert.isNull(parseTicketNumber("#"));
    });

    test("tags are folded, hyphenated, deduplicated and capped", ({ assert }) => {
        assert.deepEqual(normalizeTags(["  Payment ", "payment", "درگاه پرداخت", "", "دامنه"]), [
            "payment",
            "درگاه-پرداخت",
            "دامنه",
        ]);
        assert.lengthOf(normalizeTags(Array.from({ length: 20 }, (_, i) => `t${i}`)), SUPPORT_LIMITS.tagsMax);
    });

    test("macros fill variables and fall back", ({ assert }) => {
        const out = renderMacro("سلام {{member.first_name|همکار گرامی}}، تیکت #{{ticket.number}} در {{shop.name}} {{unknown}}.", {
            "ticket.number": "1042",
            "shop.name": "ولتا",
            "member.first_name": " ",
        });
        assert.equal(out, "سلام همکار گرامی، تیکت #1042 در ولتا .");
    });
});
