/** The API's own sentence for a failed PDF («سازندهٔ PDF در دسترس نیست»), when it sent one. */
async function refusalOf(response: Response): Promise<string | null> {
    const body = (await response.json().catch(() => null)) as { errors?: { message?: unknown }[] } | null;
    const message = body?.errors?.[0]?.message;
    return typeof message === "string" ? message : null;
}

/** Thrown with the API's reason when the document cannot be printed. */
export class PdfFileError extends Error {}

/** The PDF behind a proxy URL as an object URL, so a refusal is a message and never a page of JSON. */
export async function fetchPdf(url: string): Promise<string> {
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) throw new PdfFileError((await refusalOf(response)) ?? "");
    return URL.createObjectURL(await response.blob());
}
