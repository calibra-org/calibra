import type { HttpContext } from "@adonisjs/core/http";

/**
 * The JSON body of a Composer document write exactly as the editor sent it. The body parser trims
 * every string of a JSON body (`trimWhitespaces`, on by default), which would eat the spaces at the
 * edges of rich-text runs: `"Hello "` + bold `"world"` would be stored as `"Hello"` + `"world"` and
 * read "Helloworld". The package's validator owns every text rule of a document (plain texts are
 * trimmed there, rich runs keep their edges), so document writes read the raw body instead. Falls
 * back to the parsed body when there is no raw JSON.
 */
export function untrimmedBody(ctx: HttpContext): unknown {
    const raw = ctx.request.raw();
    if (!raw) return ctx.request.all();
    try {
        return JSON.parse(raw) as unknown;
    } catch {
        return ctx.request.all();
    }
}
