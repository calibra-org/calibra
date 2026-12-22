import type { Locale } from "@raayti/shared/i18n";

/** Saves a CSV response under the name the API gave it. */
export async function saveCsvResponse(res: Response, fallbackName: string): Promise<void> {
    const blob = await res.blob();
    const filename = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/** Fetched rather than linked, so `Accept-Language` follows the panel's language. */
export function fetchCsv(url: string, locale: Locale): Promise<Response> {
    return fetch(url, { headers: { "accept-language": locale, accept: "text/csv" } });
}
