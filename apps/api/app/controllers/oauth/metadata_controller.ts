import type { HttpContext } from "@adonisjs/core/http";

import { mcpPublicUrl, oauthDcrEnabled } from "#services/ai/mcp_config";
import { OAuthErrors } from "#services/oauth/oauth_error";

/**
 * RFC 8414 authorization server metadata (`docs/mcp.md` §4.1.1), served to clients as
 * `https://mcp.<domain>/.well-known/oauth-authorization-server` through the edge rewrite. Public
 * clients only (`token_endpoint_auth_methods_supported: ["none"]`, which is also what makes Claude
 * use CIMD); `registration_endpoint` only while DCR is on.
 */
export default class OAuthMetadataController {
    /** `GET /api/v1/oauth/metadata`. */
    async show({ response }: HttpContext) {
        const issuer = mcpPublicUrl();
        if (issuer === null) throw OAuthErrors.unavailable();
        response.header("Cache-Control", "public, max-age=3600");
        return {
            issuer,
            authorization_endpoint: `${issuer}/oauth/authorize`,
            token_endpoint: `${issuer}/oauth/token`,
            ...(oauthDcrEnabled() ? { registration_endpoint: `${issuer}/oauth/register` } : {}),
            revocation_endpoint: `${issuer}/oauth/revoke`,
            response_types_supported: ["code"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: ["none"],
            revocation_endpoint_auth_methods_supported: ["none"],
            client_id_metadata_document_supported: true,
            authorization_response_iss_parameter_supported: true,
            scopes_supported: ["shop:read", "shop:write", "offline_access"],
            ui_locales_supported: ["fa", "en"],
            service_documentation: "https://raayti.com/docs/ai",
        };
    }
}
