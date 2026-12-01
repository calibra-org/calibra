import { asciiDigits } from "./contact";

/**
 * Iranian e-commerce trust seals. The storefront never loads anything from the providers (their
 * sites are slow): it shows the seal artwork the template ships and links to the provider's
 * verification page. All a shop stores is the seal's identifiers; the verification URL is built
 * from a fixed per-provider template, so nothing a merchant pasted ever becomes markup or a URL.
 *
 * Formats (verified 2026-12-01 against live seals: Digikala, Divar, Technolife, Banimode, Basalam):
 *
 * - **eNamad** (`trustseal.enamad.ir`): `https://trustseal.enamad.ir/?id=<id>&Code=<code>`; `id`
 *   3–7 digits, `Code` 20 (older) or 32 (newer) letters and digits. The legacy
 *   `Verify.aspx?id=…&p=…` form is read too.
 * - **Samandehi** (`logo.samandehi.ir`, "نشان ملی ثبت رسانه‌های دیجیتال"):
 *   `https://logo.samandehi.ir/Verify.aspx?id=<id>&p=<p>`; `id` 4–7 digits, `p` 4 lower-case
 *   letters per digit of `id` (the snippet's logo URL carries a DIFFERENT `p`: only the verify one
 *   is kept).
 * - **Ecunion** (`ecunion.ir`, اتحادیه کشوری کسب‌وکارهای مجازی):
 *   `https://ecunion.ir/verify/<domain>?token=<token>`; the registered domain and a 20–22 character
 *   lower-case hex token. Stored as `id` = domain, `code` = token.
 *
 * eNamad and Ecunion answer their verification page only when the click carries the shop's
 * origin as the Referer, so the link must use `referrerpolicy="origin"` and never `noreferrer`.
 */
export const SEAL_PROVIDERS = ["enamad", "samandehi", "ecunion"] as const;

export type SealProvider = (typeof SEAL_PROVIDERS)[number];

/** One seal of a `trust_seals` field: identifiers only. */
export interface TrustSeal {
    provider: SealProvider;
    id: string;
    code: string;
}

export function isSealProvider(value: unknown): value is SealProvider {
    return typeof value === "string" && (SEAL_PROVIDERS as readonly string[]).includes(value);
}

const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Per provider: the identifier rules and the verification URL. */
const RULES: Record<SealProvider, { id: RegExp; code: RegExp; url(seal: TrustSeal): string }> = {
    enamad: {
        id: /^\d{3,9}$/,
        code: /^[A-Za-z0-9]{16,40}$/,
        url: (seal) => `https://trustseal.enamad.ir/?id=${seal.id}&Code=${seal.code}`,
    },
    samandehi: {
        id: /^\d{3,9}$/,
        code: /^[a-z]{12,40}$/,
        url: (seal) => `https://logo.samandehi.ir/Verify.aspx?id=${seal.id}&p=${seal.code}`,
    },
    ecunion: {
        id: HOSTNAME,
        code: /^[0-9a-f]{16,32}$/,
        url: (seal) => `https://ecunion.ir/verify/${seal.id}?token=${seal.code}`,
    },
};

/**
 * Checks a seal's identifiers (typed into the editor) and returns the canonical seal, or `null`.
 * Persian digits are read as ASCII; an Ecunion domain is lower-cased and loses a leading `www.`.
 */
export function readSeal(provider: SealProvider, rawId: unknown, rawCode: unknown): TrustSeal | null {
    if (typeof rawId !== "string" && typeof rawId !== "number") return null;
    if (typeof rawCode !== "string" && typeof rawCode !== "number") return null;
    let id = asciiDigits(String(rawId).trim());
    const code = asciiDigits(String(rawCode).trim());
    if (provider === "ecunion") id = id.toLowerCase().replace(/^www\./, "");
    if (provider === "samandehi" && code.length !== id.length * 4) return null;
    const rule = RULES[provider];
    if (!rule.id.test(id) || !rule.code.test(code)) return null;
    return { provider, id, code };
}

/** The provider's verification page for a seal (a fixed template; identifiers already validated). */
export function sealVerifyUrl(seal: TrustSeal): string {
    return RULES[seal.provider].url(seal);
}

/** Longest pasted snippet looked at; anything longer is refused before any parsing. */
export const MAX_SEAL_SNIPPET = 4000;

/**
 * Every absolute URL inside a pasted snippet (HTML entities for `&` decoded). Only the text is
 * scanned with bounded, non-backtracking patterns: no HTML is parsed, rendered or kept.
 */
function urlsIn(text: string): URL[] {
    const decoded = text
        .replace(/&amp;/gi, "&")
        .replace(/&#0*38;/g, "&")
        .replace(/&#x0*26;/gi, "&");
    const out: URL[] = [];
    for (const match of decoded.matchAll(/https?:\/\/[^\s"'<>`()\\]{1,600}/gi)) {
        try {
            out.push(new URL(match[0]));
        } catch {
            /** NOTE: not a URL after all; skip it. */
        }
        if (out.length > 20) break;
    }
    return out;
}

/** A query parameter by name, ignoring its case (`Code` and `code` both appear in real snippets). */
function param(url: URL, name: string): string | null {
    for (const [key, value] of url.searchParams) if (key.toLowerCase() === name) return value;
    return null;
}

function fromUrl(provider: SealProvider, url: URL): TrustSeal | null {
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    const path = url.pathname.toLowerCase();
    switch (provider) {
        case "enamad": {
            if (host !== "trustseal.enamad.ir" && host !== "enamad.ir" && host !== "www.enamad.ir") return null;
            if (path === "/logo.aspx") return null;
            return readSeal(provider, param(url, "id"), param(url, "code") ?? param(url, "p"));
        }
        case "samandehi": {
            if (host !== "logo.samandehi.ir") return null;
            if (path !== "/verify.aspx") return null;
            return readSeal(provider, param(url, "id"), param(url, "p"));
        }
        case "ecunion": {
            if (host !== "ecunion.ir" && host !== "www.ecunion.ir") return null;
            const match = /^\/verify\/([^/]+)\/?$/.exec(url.pathname);
            if (!match) return null;
            return readSeal(provider, decodeURIComponent(match[1]!), param(url, "token"));
        }
    }
}

/**
 * Reads a seal out of what a merchant pasted: the provider's official embed snippet (HTML, with
 * the verification URL inside an `href` or a `window.open(…)`), or the verification URL itself.
 * Only the identifiers come out; the snippet is never stored or rendered. Returns `null` when no
 * valid verification URL of `provider` is in the text.
 */
export function parseSealSnippet(provider: SealProvider, raw: unknown): TrustSeal | null {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_SEAL_SNIPPET) return null;
    for (const url of urlsIn(raw)) {
        const seal = fromUrl(provider, url);
        if (seal) return seal;
    }
    return null;
}
