import { test } from "@japa/runner";

import { recordSecurityEvent, recordSecurityEvents, SECURITY_EVENTS_PER_MINUTE } from "#services/ai/security_events";
import { admin, resetOAuth, securityEvents } from "#tests/helpers/oauth";

test.group("oauth / security event log", (group) => {
    group.each.setup(() => resetOAuth());

    test("lifecycle events are never throttled: a bulk revocation logs every grant", async ({ assert }) => {
        const count = SECURITY_EVENTS_PER_MINUTE + 20;
        recordSecurityEvents(
            Array.from({ length: count }, (_, i) => ({
                event: "grant_revoked" as const,
                reason: "owner_revoked_all",
                grantId: i + 1,
            })),
        );
        for (let i = 0; i < count; i += 1) recordSecurityEvent({ event: "code_reuse", ip: "203.0.113.9" });
        assert.lengthOf(await securityEvents("grant_revoked"), count);
        assert.lengthOf(await securityEvents("code_reuse"), count);
    });

    test("rejections are throttled per source, so one flooding source cannot silence another", async ({ assert }) => {
        for (let i = 0; i < SECURITY_EVENTS_PER_MINUTE + 10; i += 1) {
            recordSecurityEvent({ event: "assertion_rejected", reason: "mac", ip: "203.0.113.9" });
        }
        recordSecurityEvent({ event: "assertion_rejected", reason: "mac", ip: "198.51.100.4" });
        const rows = await securityEvents("assertion_rejected");
        assert.lengthOf(rows, SECURITY_EVENTS_PER_MINUTE + 1);
        assert.lengthOf(
            rows.filter((row) => row.ip === "198.51.100.4"),
            1,
        );
    });

    test("an event bound to a rolled-back transaction writes nothing and spends no budget", async ({ assert }) => {
        const trx = await admin().transaction();
        for (let i = 0; i < SECURITY_EVENTS_PER_MINUTE; i += 1) {
            recordSecurityEvent({ event: "assertion_rejected", reason: "mac", ip: "203.0.113.9" }, trx);
        }
        await trx.rollback();
        assert.lengthOf(await securityEvents("assertion_rejected"), 0);
        recordSecurityEvent({ event: "assertion_rejected", reason: "mac", ip: "203.0.113.9" });
        assert.lengthOf(await securityEvents("assertion_rejected"), 1);
    });
});
