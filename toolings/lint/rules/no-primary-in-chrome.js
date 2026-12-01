import { describeButtonElement, describeButtonVariantsCall } from "../lib/primary-action.js";

/**
 * The shell never competes with the page (design-system spec §5.1 (2)–(3), §7.1): the top bar,
 * the sidebar, the mobile nav, the account menu, the Composer entry points and the empty-state
 * primitive render zero filled primaries — Customize shop and View shop are ghost, an empty state's
 * action is `secondary`. The page's one primary lives in its `PageHeader`.
 *
 * A separate rule (not an option on `single-primary-action`) because none of the `@raayti/lint`
 * rules take options; the scope is the file list in `.oxlintrc.json`.
 */
export default {
    meta: {
        type: "problem",
        docs: { description: "No filled primary button in the app chrome (top bar, sidebar, Composer entry, empty states)." },
        messages: {
            chrome: "Chrome holds no primary (design-system spec §5.1): use `ghost` (top bar, nav) or `secondary` (empty states). The page's one primary belongs in its `PageHeader`.",
        },
    },
    create(context) {
        const check = (node, description) => {
            if (description !== null && description.primary) context.report({ node, messageId: "chrome" });
        };
        return {
            JSXOpeningElement(node) {
                check(node, describeButtonElement(node));
            },
            CallExpression(node) {
                check(node, describeButtonVariantsCall(node));
            },
        };
    },
};
