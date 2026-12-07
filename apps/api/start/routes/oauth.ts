import router from "@adonisjs/core/services/router";

import {
    oauthAuthorizeLimiter,
    oauthRegisterGlobalLimiter,
    oauthRegisterIpLimiter,
    oauthTokenClientLimiter,
    oauthTokenIpLimiter,
} from "#start/limiter";

const MetadataController = () => import("#controllers/oauth/metadata_controller");
const AuthorizeController = () => import("#controllers/oauth/authorize_controller");
const TokenController = () => import("#controllers/oauth/token_controller");
const RegistrationController = () => import("#controllers/oauth/registration_controller");
const RevocationController = () => import("#controllers/oauth/revocation_controller");

/**
 * The MCP OAuth authorization server (`docs/mcp.md` §2.3, §4.1). Public, tenant-less (the tenant
 * middleware skips `/api/v1/oauth/`), no auth: public clients only. Issuer `https://mcp.<domain>`; the
 * edge rewrites `mcp.<domain>/oauth/<x>` and `/.well-known/oauth-authorization-server` here and answers
 * 404 for these paths on `api.<domain>`. Errors use the OAuth envelope
 * (`{ error, error_description }`), not the admin one. Writes to global tables run on `postgres_admin`.
 */
router
    .group(() => {
        router.get("/metadata", [MetadataController, "show"]).as("oauth.metadata");
        router.get("/authorize", [AuthorizeController, "show"]).as("oauth.authorize").use(oauthAuthorizeLimiter);
        router.post("/token", [TokenController, "store"]).as("oauth.token").use([oauthTokenIpLimiter, oauthTokenClientLimiter]);
        router
            .post("/register", [RegistrationController, "store"])
            .as("oauth.register")
            .use([oauthRegisterIpLimiter, oauthRegisterGlobalLimiter]);
        router.post("/revoke", [RevocationController, "store"]).as("oauth.revoke");
    })
    .prefix("/api/v1/oauth");
