import type { ReactNode } from "react";

/**
 * The catalog's one markup tag, `<bdi>` (ICU tags take no attributes): a Latin term or brand inside
 * Persian copy, isolated and marked English so it reads left to right and is spoken as English.
 * Pass to `t.rich(key, richTags)`.
 */
export const richTags = {
    bdi: (chunks: ReactNode) => (
        <bdi lang="en" dir="ltr">
            {chunks}
        </bdi>
    ),
};

/**
 * The same message as plain text, for an attribute (`alt`, `aria-label`) where markup cannot go:
 * pass to `t.markup(key, plainTags)`. `<bdi>` is unwrapped; the attribute's own context isolates it.
 */
export const plainTags = {
    bdi: (chunks: string) => chunks,
};
