import { type EmbedTarget, parseEmbedUrl } from "@raayti/composer/post";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";

/** What a pasted video address reports (read through a ref, like the other post handlers). */
export interface EmbedPasteHandlers {
    /** A bare video address became the embed at `pos`; the host offers «به‌صورت پیوند بماند». */
    onEmbedPasted: (pos: number, url: string, target: EmbedTarget) => void;
}

export const NO_EMBED_PASTE_HANDLERS: { current: EmbedPasteHandlers } = { current: { onEmbedPasted: () => undefined } };

/**
 * A bare Aparat / YouTube address pasted on an empty top-level line becomes a video block (§6.5 of
 * the blog spec). Anything else (text around the address, a line inside a list, a callout or a
 * table, a non-empty line) pastes as usual, where autolink makes it a link.
 */
export function embedPaste(handlers: { current: EmbedPasteHandlers } = NO_EMBED_PASTE_HANDLERS) {
    return Extension.create({
        name: "raaytiEmbedPaste",
        addProseMirrorPlugins() {
            return [
                new Plugin({
                    key: new PluginKey("raaytiEmbedPaste"),
                    props: {
                        handlePaste(view, event, slice) {
                            const plain = event.clipboardData?.getData("text/plain");
                            const url = (plain || slice.content.textBetween(0, slice.content.size, "\n")).trim();
                            const target = parseEmbedUrl(url);
                            if (target === null) return false;
                            const { selection, schema } = view.state;
                            const { $from } = selection;
                            const embed = schema.nodes.embed;
                            if (embed === undefined || !selection.empty || $from.depth !== 1) return false;
                            if ($from.parent.type !== schema.nodes.paragraph || $from.parent.content.size !== 0) return false;
                            const pos = $from.before();
                            const node = embed.create({
                                provider: target.provider,
                                id: target.id,
                                caption: "",
                                start: target.start ?? null,
                            });
                            view.dispatch(view.state.tr.replaceWith(pos, pos + $from.parent.nodeSize, node).scrollIntoView());
                            handlers.current.onEmbedPasted(pos, url, target);
                            return true;
                        },
                    },
                }),
            ];
        },
    });
}
