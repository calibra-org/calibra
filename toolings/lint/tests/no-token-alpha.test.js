import rule from "../rules/no-token-alpha.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("no-token-alpha", rule, {
    valid: [
        '<div className="bg-inset border-border-subtle text-faint bg-success-subtle bg-selected hover:bg-accent" />',
        /** The spec's allowlist: focus halos, blur chrome, overlays on images and the inverse surface. */
        '<input className="focus-visible:ring-2 focus-visible:ring-ring/20 aria-invalid:ring-danger/20" />',
        '<header className="bg-card/95 backdrop-blur bg-background/80 bg-popover/95 bg-dialog/95" />',
        '<div className="bg-foreground/60 text-background/80 hover:bg-background/10" />',
        /** Arbitrary values and non-colour fractions are not alpha on a token. */
        '<div className="bg-[url(/hero.png)] w-1/2 translate-x-1/2 inset-x-1/3" />',
        /** A raw palette step is `semantic-tokens`' business, not this rule's. */
        '<div className="bg-black/40" />',
        '<div className="bg-mk-shop-accent-subtle border-mk-on-swatch-track" />',
        /** A partial token against a template expression is not judged. */
        "const c = `bg-${tone}/10 p-2`;",
        'const copy = "about 3/4 of orders";',
    ],
    invalid: [
        { code: '<div className="bg-muted/40" />', errors: [{ messageId: "alpha" }] },
        { code: '<div className="hover:bg-accent/60" />', errors: [{ messageId: "alpha" }] },
        { code: '<div className="border-border/60 p-2" />', errors: [{ messageId: "alpha" }] },
        { code: '<div className="text-muted-foreground/70" />', errors: [{ messageId: "alpha" }] },
        { code: '<div className="bg-success/10" />', errors: [{ messageId: "alpha" }] },
        { code: '<div className="dark:bg-danger/14" />', errors: [{ messageId: "alpha" }] },
        { code: '<div className="border-primary/30" />', errors: [{ messageId: "alpha" }] },
        { code: '<div className="data-[state=open]:bg-primary/[0.04]" />', errors: [{ messageId: "alpha" }] },
        {
            code: '<div className="border-t-border/60 divide-border/40" />',
            errors: [{ messageId: "alpha" }, { messageId: "alpha" }],
        },
        { code: '<div className="bg-card/40" />', errors: [{ messageId: "alpha" }] },
        /** Calm Neutral's tokens: the pill wash, the dot, the controls and the halo already carry their tint. */
        { code: '<div className="bg-accent-subtle/60" />', errors: [{ messageId: "alpha" }] },
        { code: '<span className="bg-success-dot/50" />', errors: [{ messageId: "alpha" }] },
        {
            code: '<div className="border-control/70 border-table-rule/50" />',
            errors: [{ messageId: "alpha" }, { messageId: "alpha" }],
        },
        { code: '<input className="focus-visible:ring-focus-halo/40" />', errors: [{ messageId: "alpha" }] },
        { code: "const c = `p-2 ring-primary/40 ${extra}`;", errors: [{ messageId: "alpha" }] },
        /** The marketing site's `--mk-*` tokens carry their alpha inside the token too. */
        { code: '<div className="bg-mk-shop-accent/5" />', errors: [{ messageId: "alpha" }] },
        { code: '<span className="border-mk-on-swatch-track/40" />', errors: [{ messageId: "alpha" }] },
    ],
});
