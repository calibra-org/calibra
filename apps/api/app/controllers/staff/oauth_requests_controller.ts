import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import { AiErrors } from "#exceptions/ai_error";
import { mcpPublicUrl } from "#services/ai/mcp_config";
import { recordSecurityEvent } from "#services/ai/security_events";
import { decideRequest, usableRequest } from "#services/oauth/authorization_requests";
import { findClientById } from "#services/oauth/client_registry";
import { consentView } from "#services/oauth/consent_view";
import { withResponseParams } from "#services/oauth/redirect_rule";

/**
 * The consent page's account-level reads (`docs/mcp.md` §4.2): the pending `mar_` request with the
 * client presentation and the caller's active shops (each with its `max_access`), and deny. Approve
 * is a shop route (`POST /admin/ai/authorizations`). Tenant-less, `postgres_admin`; never under a
 * console impersonation token.
 */
export default class StaffOAuthRequestsController {
    /** `GET /api/v1/staff/oauth/requests/:public_id`. */
    async show({ params, response, account }: HttpContext) {
        response.header("Cache-Control", "no-store");
        const request = await usableRequest(params.public_id);
        const client = await findClientById(request.clientId);
        if (!client || client.blockedAt !== null) throw AiErrors.oauthRequestNotFound();
        return { data: await consentView(account!, request, client) };
    }

    /** `POST /api/v1/staff/oauth/requests/:public_id/deny`. */
    async deny({ params, request: http, response, account }: HttpContext) {
        response.header("Cache-Control", "no-store");
        const request = await usableRequest(params.public_id);
        const decided = await decideRequest(db.connection("postgres_admin"), request.id, {
            decision: "denied",
            accountId: Number(account!.id),
            tenantId: null,
        });
        if (!decided) throw AiErrors.oauthRequestUsed();
        recordSecurityEvent({
            event: "consent_denied",
            clientId: request.clientId,
            accountId: Number(account!.id),
            ip: http.ip(),
        });
        const redirectTo = withResponseParams(request.redirectUri, {
            error: "access_denied",
            state: request.state,
            iss: mcpPublicUrl(),
        });
        return { data: { redirect_to: redirectTo } };
    }
}
