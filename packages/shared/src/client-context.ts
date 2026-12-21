/**
 * Reads back the device context a support ticket carries (`context.browser`, `context.screen`),
 * written by the admin's `describeBrowser` as "Chrome 131 · Windows" and "1440×900", so both
 * operator panels can show a logo, a version and a screen icon instead of the raw string. Codes are
 * `@raayti/shared/provider-logos` keys. Pure: anything unrecognised comes back `null` and the caller
 * shows the text as it was.
 */

/** A browser or operating system recognised in the stored text. */
export interface ClientPart {
    /** The provider-logos key (`chrome`, `windows`, …). */
    code: string;
    /** The name as written (`Chrome`, `Samsung Internet`). */
    name: string;
    /** The major version when the text has one (`131`). */
    version: string | null;
}

export interface ClientBrowser {
    browser: ClientPart | null;
    os: ClientPart | null;
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
    [/^samsung\s*internet$/i, "samsung_internet"],
    [/^(microsoft\s*)?edge$/i, "edge"],
    [/^opera$/i, "opera"],
    [/^firefox$/i, "firefox"],
    [/^(google\s*)?chrome$/i, "chrome"],
    [/^safari$/i, "safari"],
    [/^yandex(\s*browser)?$/i, "yandex"],
];

const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
    [/^windows$/i, "windows"],
    [/^(macos|mac\s*os(\s*x)?)$/i, "macos"],
    [/^ios$/i, "ios"],
    [/^ipados$/i, "ios"],
    [/^android$/i, "android"],
    [/^linux$/i, "linux"],
    [/^chrome\s*os$/i, "chromeos"],
];

/** Splits "Name 131" into the name and its version. */
function nameAndVersion(text: string): { name: string; version: string | null } {
    const match = /^(.*?)\s+v?(\d+(?:\.\d+)*)$/.exec(text.trim());
    if (match) return { name: match[1]!.trim(), version: match[2]! };
    return { name: text.trim(), version: null };
}

function recognise(text: string, table: ReadonlyArray<[RegExp, string]>): ClientPart | null {
    const { name, version } = nameAndVersion(text);
    const hit = table.find(([pattern]) => pattern.test(name));
    return hit ? { code: hit[1], name, version } : null;
}

/** "Chrome 131 · Windows" → the browser and the OS; either is `null` when it is not recognised. */
export function parseClientBrowser(value: unknown): ClientBrowser {
    if (typeof value !== "string" || value.trim() === "") return { browser: null, os: null };
    const parts = value
        .split(/\s*[·•|]\s*/)
        .map((part) => part.trim())
        .filter(Boolean);
    let browser: ClientPart | null = null;
    let os: ClientPart | null = null;
    for (const part of parts) {
        browser ??= recognise(part, BROWSERS);
        os ??= recognise(part, SYSTEMS);
    }
    return { browser, os };
}

/** A screen size from "1440×900" (also `x` / `*`), with a rough device class by width. */
export interface ClientScreen {
    width: number;
    height: number;
    kind: "phone" | "tablet" | "desktop";
}

/** Phones are under 600 CSS px wide, tablets under 1024. */
export function parseClientScreen(value: unknown): ClientScreen | null {
    if (typeof value !== "string") return null;
    const match = /^\s*(\d{2,5})\s*[×x*]\s*(\d{2,5})\s*$/i.exec(value);
    if (!match) return null;
    const width = Number(match[1]);
    const height = Number(match[2]);
    const kind = width < 600 ? "phone" : width < 1024 ? "tablet" : "desktop";
    return { width, height, kind };
}
