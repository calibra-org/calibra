import transmit from "@adonisjs/transmit/services/main";

import { isMemberRole } from "#authz/roles";
import OrderExport from "#models/order_export";
import ProductExport from "#models/product_export";
import ProductImport from "#models/product_import";
import { setSseClients } from "#services/metrics/domain_metrics";
import { canSeeTicket, viewerOf } from "#services/support/ticket_access";
import { staffGate } from "#start/staff_routes";

/**
 * Server-Sent Events backbone — `@adonisjs/transmit` handles the HTTP plumbing, channel registry,
 * heartbeats, and lifecycle. We only define:
 *
 *   1. The Transmit HTTP routes (`/__transmit/{events,subscribe,unsubscribe}`), gated like every
 *      shop-admin route (`docs/multi-workspace.md` §2.4): the `staff` guard resolves the caller's
 *      live membership in the shop named by `X-Raayti-Tenant` (set by the admin's transmit BFF), then
 *      `member({ min: "staff" })`. A shopper token or an anonymous browser cannot open a stream; a
 *      non-member gets the shared 404. A stream already open survives a removal until it reconnects
 *      (new notifications stop at once: the notifier fans out to live memberships only).
 *   2. `authorize` callbacks for the `imports/:importId` and `exports/:exportId` channels —
 *      every subscribe attempt must own the row.
 *   3. Subscribe / unsubscribe metric hooks — the per-channel-root subscriber gauge
 *      (`raayti_sse_clients`) ticks up on subscribe and down on unsubscribe so the dashboard can
 *      surface "operators currently watching this import run" without polling.
 *
 * Broadcasts happen from the runner side via `transmit.broadcast(`imports/${id}`, event)` etc.;
 * no `subscribe` plumbing lives in our controllers anymore.
 */

transmit.registerRoutes((route) => {
    route.use(staffGate({ min: "staff" }));
});

transmit.authorize<{ importId: string }>("imports/:importId", async (ctx, { importId }) => {
    const user = ctx.auth.user;
    if (user === undefined || user === null) return false;
    const row = await ProductImport.find(importId);
    return row !== null && Number(row.userId) === Number(user.id);
});

transmit.authorize<{ exportId: string }>("exports/:exportId", async (ctx, { exportId }) => {
    const user = ctx.auth.user;
    if (user === undefined || user === null) return false;
    const row = await ProductExport.find(exportId);
    return row !== null && Number(row.userId) === Number(user.id);
});

/** `order-exports/:exportId` — queued orders export progress. Owner only, within their own shop. */
transmit.authorize<{ exportId: string }>("order-exports/:exportId", async (ctx, { exportId }) => {
    const user = ctx.auth.user;
    if (user === undefined || user === null) return false;
    const row = await OrderExport.find(Number(exportId) || 0);
    return row !== null && Number(row.userId) === Number(user.id) && String(row.tenantId) === String(user.tenantId);
});

/**
 * `notifications/:tenantId/:userId` — one team member's bell. Only that user may subscribe, and only
 * within their own shop (user ids are global, the tenant segment is defense in depth).
 */
transmit.authorize<{ tenantId: string; userId: string }>("notifications/:tenantId/:userId", async (ctx, { tenantId, userId }) => {
    const user = ctx.auth.user;
    if (user === undefined || user === null || !isMemberRole(user.role) || user.deletedAt) return false;
    return String(user.id) === userId && String(user.tenantId) === tenantId;
});

/**
 * `support-tickets/:tenantId/:ticketId` — one Raayti Support thread (new message, status, read
 * receipt, typing). A member of that shop who may see the ticket: the same rule as the thread page
 * (owner / admin all; staff their own, CC'd and shared tickets). The payload is only `{ type }`; the
 * client refetches the thread, so nothing a member may not read travels over the stream.
 */
transmit.authorize<{ tenantId: string; ticketId: string }>(
    "support-tickets/:tenantId/:ticketId",
    async (ctx, { tenantId, ticketId }) => {
        const user = ctx.auth.user;
        if (user === undefined || user === null || !isMemberRole(user.role) || user.deletedAt) return false;
        if (String(user.tenantId) !== tenantId || !/^[1-9]\d{0,17}$/.test(ticketId)) return false;
        return canSeeTicket(viewerOf(user), Number(ticketId));
    },
);

/**
 * Track active subscribers per channel root. We collapse `imports/123` and `imports/456` to the
 * `imports` channel root so the gauge stays bounded (one series per known root, not one per id).
 * Cardinality is the same handful of roots over the process's lifetime.
 */
const sseSubscriberCounts = new Map<string, number>();
const KNOWN_CHANNEL_ROOTS = ["imports", "exports", "order-exports", "notifications", "support-tickets"] as const;
for (const root of KNOWN_CHANNEL_ROOTS) {
    sseSubscriberCounts.set(root, 0);
    setSseClients(root, 0);
}

function channelRoot(channel: string): string {
    const slash = channel.indexOf("/");
    return slash === -1 ? channel : channel.slice(0, slash);
}

transmit.on("subscribe", ({ channel }) => {
    const root = channelRoot(channel);
    const next = (sseSubscriberCounts.get(root) ?? 0) + 1;
    sseSubscriberCounts.set(root, next);
    setSseClients(root, next);
});

transmit.on("unsubscribe", ({ channel }) => {
    const root = channelRoot(channel);
    const next = Math.max(0, (sseSubscriberCounts.get(root) ?? 0) - 1);
    sseSubscriberCounts.set(root, next);
    setSseClients(root, next);
});
