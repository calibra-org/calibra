import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";
import { oauthDcrEnabled } from "#services/ai/mcp_config";
import { registerDcrClient } from "#services/oauth/client_registry";
import { OAuthErrors } from "#services/oauth/oauth_error";
import { containsProtectedName } from "#services/oauth/protected_names";
import { isAllowedRedirectUri } from "#services/oauth/redirect_rule";

const GRANT_TYPES = ["authorization_code", "refresh_token"] as const;

function optionalText(value: unknown, max: number): string | null | false {
    if (value === undefined || value === null) return null;
    return typeof value === "string" && value.length <= max ? value : false;
}

function optionalHttpsUrl(value: unknown): string | null | false {
    const text = optionalText(value, 2048);
    if (text === null || text === false) return text;
    try {
        return new URL(text).protocol === "https:" ? text : false;
    } catch {
        return false;
    }
}

/**
 * Dynamic client registration, RFC 7591 (`docs/mcp.md` §4.1.4): the fallback for clients without
 * CIMD. Public clients only (`token_endpoint_auth_method` absent or `none`), 1–5 redirect URIs under
 * the redirect rule, no protected names, never verified. 404 while `OAUTH_DCR_ENABLED` is off.
 */
export default class OAuthRegistrationController {
    /** `POST /api/v1/oauth/register`. */
    async store({ request, response }: HttpContext) {
        if (!oauthDcrEnabled()) throw AiErrors.routeNotFound();
        response.header("Cache-Control", "no-store");
        const body = request.body() as Record<string, unknown>;

        const redirects = body.redirect_uris;
        if (!Array.isArray(redirects) || redirects.length < 1 || redirects.length > 5) {
            throw OAuthErrors.invalidRedirectUri("redirect_uris must list 1 to 5 URIs.");
        }
        if (!redirects.every((uri) => isAllowedRedirectUri(uri))) throw OAuthErrors.invalidRedirectUri();
        const redirectUris = [...new Set(redirects as string[])];

        const name = typeof body.client_name === "string" ? body.client_name.trim() : "";
        if (name.length === 0 || name.length > 200)
            throw OAuthErrors.invalidClientMetadata("client_name is required (at most 200 characters).");
        if (containsProtectedName(name)) throw OAuthErrors.invalidClientMetadata("client_name is not allowed.");

        const method = body.token_endpoint_auth_method;
        if (method !== undefined && method !== "none")
            throw OAuthErrors.invalidClientMetadata("Only public clients (none) are supported.");
        const appType = body.application_type ?? "native";
        if (appType !== "native" && appType !== "web")
            throw OAuthErrors.invalidClientMetadata("application_type must be native or web.");
        const grantTypes = body.grant_types ?? [...GRANT_TYPES];
        if (
            !Array.isArray(grantTypes) ||
            grantTypes.length === 0 ||
            !grantTypes.every((type) => (GRANT_TYPES as readonly unknown[]).includes(type))
        ) {
            throw OAuthErrors.invalidClientMetadata("grant_types may only hold authorization_code and refresh_token.");
        }
        const responseTypes = body.response_types ?? ["code"];
        if (!Array.isArray(responseTypes) || responseTypes.length !== 1 || responseTypes[0] !== "code") {
            throw OAuthErrors.invalidClientMetadata('response_types must be ["code"].');
        }
        const clientUri = optionalHttpsUrl(body.client_uri);
        const logoUri = optionalHttpsUrl(body.logo_uri);
        const softwareId = optionalText(body.software_id, 200);
        const softwareVersion = optionalText(body.software_version, 100);
        if (clientUri === false || logoUri === false || softwareId === false || softwareVersion === false) {
            throw OAuthErrors.invalidClientMetadata("client_uri, logo_uri, software_id or software_version is invalid.");
        }

        const client = await registerDcrClient(
            {
                clientName: name,
                redirectUris,
                applicationType: appType,
                grantTypes: [...new Set(grantTypes as string[])],
                clientUri,
                logoUri,
                softwareId,
                softwareVersion,
            },
            request.ip(),
        );
        response.status(201);
        return {
            client_id: client.clientId,
            client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
            client_name: client.clientName,
            redirect_uris: client.redirectUris,
            grant_types: [...new Set(grantTypes as string[])],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
            application_type: client.applicationType,
            ...(clientUri ? { client_uri: clientUri } : {}),
            ...(logoUri ? { logo_uri: logoUri } : {}),
            ...(softwareId ? { software_id: softwareId } : {}),
            ...(softwareVersion ? { software_version: softwareVersion } : {}),
        };
    }
}
