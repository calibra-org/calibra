import type { HttpContext } from "@adonisjs/core/http";

import { formField } from "#services/oauth/form";
import { OAuthErrors } from "#services/oauth/oauth_error";
import { revokeToken } from "#services/oauth/token_service";

/**
 * Token revocation, RFC 7009 (`docs/mcp.md` §4.1.5): a `mat_` ends that token, a `mrt_` ends the
 * whole grant (`client_revoked`). Always 200 with an empty body (an unknown token, another client's
 * token or another kind is ignored, so the endpoint tells a guesser nothing); only a malformed request
 * is 400.
 */
export default class OAuthRevocationController {
    /** `POST /api/v1/oauth/revoke`. */
    async store({ request, response }: HttpContext) {
        response.header("Cache-Control", "no-store");
        const body = request.body() as Record<string, unknown>;
        const token = formField(body, "token");
        const clientId = formField(body, "client_id");
        if (!token || !clientId) throw OAuthErrors.invalidRequest("token and client_id are required.");
        await revokeToken({ token, clientId });
        return response.status(200).send("");
    }
}
