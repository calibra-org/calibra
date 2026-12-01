import { describeButtonElement, describeButtonVariantsCall, insideOverlay } from "../lib/primary-action.js";

/**
 * One loud thing per view (design-system spec §5.1, §7.1): a module renders at most one filled
 * primary button outside overlays. Panel-kit's `Button` defaults to `secondary`, so a primary is
 * always an explicit `variant="primary"` — a literal, a conditional branch (counts once), or
 * `buttonVariants({ variant: "primary" })`. A toned fill (`tone="danger"`) is a confirm, not the
 * page primary.
 *
 * A primary inside a dialog, sheet, drawer, popover, popup or menu element (or one of its props, such
 * as `render` or `footer`) is skipped: each overlay has its own single primary. Two branches that
 * never render together take a one-line disable naming why.
 *
 * Also reports the deprecated `variant="default"` (renamed `primary`), with an autofix.
 */
export default {
    meta: {
        type: "problem",
        fixable: "code",
        docs: { description: "At most one filled primary button per module, outside overlays." },
        messages: {
            multiple:
                "A view has one primary action (design-system spec §5.1). This module already renders one; make this `secondary`, `outline` or `ghost`, or move it into the page header's `primaryAction` slot. If the two never render together, disable this line and say why.",
            deprecatedDefault: 'The button variant `default` was renamed `primary`. Write `variant="primary"` on purpose.',
        },
    },
    create(context) {
        const primaries = [];

        const record = (node, description) => {
            for (const entry of description.literals) {
                if (entry.value !== "default") continue;
                context.report({
                    node: entry.node,
                    messageId: "deprecatedDefault",
                    fix: (fixer) => {
                        const raw = context.sourceCode.getText(entry.node);
                        return fixer.replaceText(entry.node, raw.replace("default", "primary"));
                    },
                });
            }
            if (!description.primary || insideOverlay(node)) return;
            primaries.push(node);
        };

        return {
            JSXOpeningElement(node) {
                const description = describeButtonElement(node);
                if (description !== null) record(node, description);
            },
            CallExpression(node) {
                const description = describeButtonVariantsCall(node);
                if (description !== null) record(node, description);
            },
            "Program:exit"() {
                for (const node of primaries.slice(1)) context.report({ node, messageId: "multiple" });
            },
        };
    },
};
