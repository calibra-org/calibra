import type { HttpContext } from "@adonisjs/core/http";

import { isPlatformHost } from "#services/platform/domain_suffixes";
import { resolveTenantByHost } from "#services/tenant_resolver";

/** A plausible DNS hostname: dot-separated LDH labels, at least two of them, ≤ 253 chars. */
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

/** Lower-cases and strips a trailing root dot; `null` for anything that is not a hostname. */
export function normalizeAskDomain(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const domain = raw.trim().toLowerCase().replace(/\.$/, "");
    return HOSTNAME.test(domain) ? domain : null;
}

/**
 * Caddy on-demand TLS gate (`on_demand_tls { ask http://api:3333/internal/tls/ask }`). Before
 * issuing a certificate for an unknown SNI, Caddy asks here with `?domain=<host>`; a 2xx lets it
 * proceed, anything else refuses. Allowed only when the host is a `tenant_domains` row whose tenant
 * is live and `active` — so a stranger pointing DNS at the VPS cannot make Caddy burn ACME rate
 * limits on hosts the platform does not serve. A platform host (`api.`, `console.`, `admin.`, `www.`,
 * `mail.`, any reserved label, either apex) is refused before any lookup with `reason: platform_host`:
 * with one apex for shops and platform it is syntactically a shop host, but it is never one.
 *
 * Resolution reuses the tenant resolver's 60s cache, so a burst of handshakes costs one query.
 */
export default class TlsAskController {
    async show({ request, response }: HttpContext) {
        const domain = normalizeAskDomain(request.qs().domain);
        if (domain === null) {
            return response.status(400).send({ allowed: false, reason: "invalid_domain" });
        }
        if (isPlatformHost(domain)) {
            return response.status(404).send({ allowed: false, reason: "platform_host" });
        }
        const tenant = await resolveTenantByHost(domain);
        if (!tenant || tenant.status !== "active") {
            return response.status(404).send({ allowed: false, reason: "unknown_domain" });
        }
        return response.status(200).send({ allowed: true });
    }
}
