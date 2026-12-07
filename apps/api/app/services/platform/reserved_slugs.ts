/**
 * Labels that must never become a shop slug. With one apex (`raayti.com`) every platform host is
 * also a syntactically valid shop host — `api.raayti.com` is `<slug>.raayti.com` for slug `api` —
 * so every label the platform serves, or may serve, under its apex is reserved here.
 *
 * The list is mirrored in `deploy/caddy/Caddyfile` (the `@platform_label` guard on the shop
 * wildcard site), and `tests/unit/platform/reserved_slugs.spec.ts` fails when the two differ or when
 * any `<label>.{$RAAYTI_DOMAIN}` host in the Caddyfile, `caddy/sites/*`, or `compose.yaml` is not in
 * it. Add a label here and in the Caddyfile together.
 *
 * Underscore names (`_dmarc`, `_domainkey`, `_acme-challenge`) need no entry: the slug format
 * (lowercase alphanumerics joined by single dashes) already refuses them, and `xn--` punycode labels.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
    /** Platform apps on the shared apex (deploy/caddy/Caddyfile, compose.yaml, caddy/sites/*). */
    "admin",
    "api",
    "console",
    "mail",
    "media",
    "www",
    /** Mail and DNS infrastructure: mailbox / role names and the hosts mail clients probe. */
    "abuse",
    "autoconfig",
    "autodiscover",
    "dns",
    "email",
    "ftp",
    "hostmaster",
    "imap",
    "mx",
    "no-reply",
    "noreply",
    "ns",
    "ns1",
    "ns2",
    "ns3",
    "ns4",
    "pop",
    "pop3",
    "postmaster",
    "smtp",
    "webmail",
    /** Environments: `staging.raayti.com` carries a whole stack, the rest may later. */
    "alpha",
    "beta",
    "demo",
    "dev",
    "develop",
    "local",
    "preview",
    "prod",
    "production",
    "qa",
    "sandbox",
    "stage",
    "staging",
    "test",
    "testing",
    /** Platform and operations UIs (the observability estate, object storage, search, edge plumbing). */
    "alertmanager",
    "assets",
    "callback",
    "cdn",
    "edge",
    "errors",
    "files",
    "gateway",
    "git",
    "glitchtip",
    "grafana",
    "images",
    "img",
    "internal",
    "logs",
    "loki",
    "meilisearch",
    "metrics",
    "minio",
    "monitor",
    "prometheus",
    "proxy",
    "registry",
    "s3",
    "search",
    "static",
    "status",
    "storage",
    "system",
    "tempo",
    "traces",
    "uptime",
    "vpn",
    "webhook",
    "webhooks",
    "ws",
    /** Product, account and brand names the platform may claim. */
    "about",
    "account",
    "accounts",
    "ads",
    "affiliate",
    "app",
    "apps",
    "auth",
    "billing",
    "blog",
    "careers",
    "checkout",
    "dashboard",
    "docs",
    "help",
    "id",
    "invoice",
    "jobs",
    "legal",
    "login",
    "marketing",
    "mcp",
    "my",
    "news",
    "oauth",
    "partners",
    "pay",
    "payment",
    "payments",
    "platform",
    "privacy",
    "raayti",
    "register",
    "root",
    "security",
    "shop",
    "shops",
    "signin",
    "signup",
    "sso",
    "store",
    "support",
    "terms",
    "trust",
    /**
     * First path segments of the shared admin host (`dashboard.<domain>/<shop-slug>/…`,
     * `docs/multi-workspace.md` §2.1): the locale codes of `@raayti/shared/i18n` (listed literally;
     * the spec checks the registry) and the account-level pages. `login`, `shops`, `account`, `api`
     * and `dev` are reserved above already.
     */
    "en",
    "fa",
    "forgot-password",
    "invite",
    "logout",
    "reset-password",
]);

/**
 * Whether `slug` is all digits. Refused everywhere a slug is chosen: a numeric reference is read as
 * a tenant id (`resolveTenantByRef`), so `/42/orders` on the admin host must never name a shop.
 */
export function isAllDigitSlug(slug: string): boolean {
    return /^\d+$/.test(slug.trim());
}

/** Whether `slug` (any case, surrounding whitespace ignored) is a reserved platform label. */
export function isReservedSlug(slug: string): boolean {
    return RESERVED_SLUGS.has(slug.toLowerCase().trim());
}
