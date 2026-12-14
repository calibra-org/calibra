import { CALLOUT_TONES, type CalloutTone, POST_DEFAULTS } from "@raayti/composer/post";
import { TextSelection } from "@tiptap/pm/state";
import { findWrapping } from "@tiptap/pm/transform";
import { Extension, InputRule } from "@tiptap/react";

import { hasTocMarker } from "./toc-marker";

/** Tone words after `:::`: the stored names, and the Persian labels the interface shows. */
const TONE_WORDS: Record<string, CalloutTone> = {
    ...Object.fromEntries(CALLOUT_TONES.map((tone) => [tone, tone])),
    نکته: "info",
    پیشنهاد: "tip",
    هشدار: "warning",
    خطر: "danger",
};

/** The callout's tone for the word typed after `:::` (none: the default; an unknown word: no callout). */
export function calloutToneOf(word: string | undefined): CalloutTone | null {
    if (word === undefined || word === "") return POST_DEFAULTS.calloutTone;
    return TONE_WORDS[word.toLowerCase()] ?? null;
}

/**
 * `:::` + space (or `:::tip`, `:::هشدار` …) at the start of a paragraph wraps it in a callout of
 * that tone. Where a callout cannot go (a list, a callout, a table cell) the text stays as typed.
 */
const calloutRule = new InputRule({
    find: /^:::([A-Za-z؀-ۿ]*)\s$/,
    handler: ({ state, range, match }) => {
        const tone = calloutToneOf(match[1]);
        const type = state.schema.nodes.callout;
        if (tone === null || type === undefined) return null;
        const { tr } = state;
        tr.delete(range.from, range.to);
        const blockRange = tr.doc.resolve(range.from).blockRange();
        const wrapping = blockRange && findWrapping(blockRange, type, { tone });
        if (!wrapping) return null;
        tr.wrap(blockRange, wrapping);
    },
});

/**
 * `[toc]` + space as the whole text of a top-level paragraph puts the table of contents there, with
 * an empty paragraph after it for the caret. Refused (the text stays) inside a list, a callout or a
 * table cell, and when the post already has its one table of contents.
 */
const tocRule = new InputRule({
    find: /^\[toc\]\s$/i,
    handler: ({ state, range, match }) => {
        const toc = state.schema.nodes.tocMarker;
        const paragraph = state.schema.nodes.paragraph;
        const $from = state.doc.resolve(range.from);
        if (toc === undefined || paragraph === undefined || $from.depth !== 1 || hasTocMarker(state.doc)) return null;
        if ($from.parent.type !== paragraph || $from.parent.textContent.trimEnd() !== match[0].trimEnd()) return null;
        const { tr } = state;
        const start = $from.before();
        tr.replaceWith(start, $from.after(), [toc.create(), paragraph.create()]);
        tr.setSelection(TextSelection.create(tr.doc, start + 2));
    },
});

/**
 * The post's own Markdown shortcuts on top of StarterKit's (`##`, `-`, `1.`, `>`, ```` ``` ````,
 * `---`): `:::` makes a callout and `[toc]` the table of contents. Like StarterKit's, they leave the
 * typed text alone wherever the block cannot go.
 */
export const PostInputRules = Extension.create({
    name: "raaytiPostInputRules",
    addInputRules() {
        return [calloutRule, tocRule];
    },
});
