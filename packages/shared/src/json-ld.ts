/**
 * The JSON text of a JSON-LD `<script type="application/ld+json">` block. `JSON.stringify` alone is
 * not safe inside `<script>`: a value holding `</script>` would end the element. Every `<` is written
 * as its JSON escape (`\u003c`), so no tag can ever start inside the data, and the JSON still parses
 * to the same value. Each app renders the `<script>` element itself (this package ships no components).
 */
export function jsonLdText(data: unknown): string {
    return JSON.stringify(data).replace(/</g, "\\u003c");
}
