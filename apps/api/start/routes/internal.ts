import router from "@adonisjs/core/services/router";

import internalNetwork from "#middleware/internal_network_middleware";

const TlsAskController = () => import("#controllers/internal/tls_ask_controller");

/**
 * Infra-only routes for sibling containers on the private network (Caddy's on-demand TLS gate).
 * Unversioned and outside `/api/v1` — not part of the public contract, so not in the OpenAPI spec.
 * Guarded by {@link internalNetwork} here and refused at the edge.
 */
router
    .group(() => {
        router.get("/tls/ask", [TlsAskController, "show"]).as("internal.tls.ask");
    })
    .prefix("/internal")
    .use(internalNetwork);
