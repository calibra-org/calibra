import type { PageDefinition } from "../../core/manifest";

/** How the sign-in page is laid out on wide screens: the form beside a patterned panel, or one centred card. */
export const LOGIN_LAYOUTS = ["split", "centered"] as const;

export type LoginLayout = (typeof LOGIN_LAYOUTS)[number];

/**
 * The bazaar sign-in page (`/login`). It has no sections: the form is the template's, and the page's
 * own settings are all a merchant changes, so the editor shows them in place of the outline.
 */
export const LOGIN_PAGE: PageDefinition = {
    key: "login",
    label: "composer.pages.login",
    sample: "login",
    zones: [],
    settings: [
        {
            key: "layout",
            kind: "segmented",
            look: "cards",
            label: "composer.fields.login_layout",
            help: "composer.fields.login_layout_help",
            group: "appearance",
            options: LOGIN_LAYOUTS.map((value) => ({
                value,
                label: `composer.options.login_layout.${value}`,
                drawing: `login_${value}`,
            })),
            default: "split",
        },
    ],
    defaultComposition: () => ({ zones: {}, settings: { layout: "split" } }),
};
