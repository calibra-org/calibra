import rule from "../rules/marketing-violet-scope.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("marketing-violet-scope", rule, {
    valid: [
        '<h2 className="text-foreground-heading" />',
        /** The white label on a primary fill, the focus ring and the neutral accent wash are not violet. */
        '<span className="text-primary-foreground ring-ring bg-accent hover:bg-accent" />',
        '<div className="bg-card border-border text-muted-foreground" />',
        /** `accent` is the neutral ink wash; the focus halo is focus indication, not brand. */
        '<div className="bg-accent text-accent-foreground shadow-focus-halo" />',
        /** Words in prose and partial tokens against an interpolation are not classes. */
        'const copy = "primary colour is violet";',
        "const c = `bg-${tone} p-2`;",
    ],
    invalid: [
        { code: '<a className="bg-primary text-primary-foreground" />', errors: [{ messageId: "violet" }] },
        { code: '<a className="hover:bg-primary-hover" />', errors: [{ messageId: "violet" }] },
        { code: '<h2 className="text-primary" />', errors: [{ messageId: "violet" }] },
        {
            code: '<div className="border-primary border-s-primary" />',
            errors: [{ messageId: "violet" }, { messageId: "violet" }],
        },
        { code: '<a className="text-link hover:decoration-link" />', errors: [{ messageId: "violet" }, { messageId: "violet" }] },
        { code: '<div className="bg-[hsl(var(--violet-3))]" />', errors: [{ messageId: "violet" }] },
        { code: '<span className="bg-brand-purple" />', errors: [{ messageId: "violet" }] },
        /** The violet pill / icon disc PLAN §3.3 forbids, spelled through the subtle-accent and selected tokens. */
        {
            code: '<span className="bg-accent-subtle text-accent-subtle-foreground border-accent-subtle-border" />',
            errors: [{ messageId: "violet" }, { messageId: "violet" }, { messageId: "violet" }],
        },
        {
            code: '<li className="bg-selected hover:bg-selected-hover" />',
            errors: [{ messageId: "violet" }, { messageId: "violet" }],
        },
        {
            code: '<li className="border-s-selected-edge text-selected-foreground" />',
            errors: [{ messageId: "violet" }, { messageId: "violet" }],
        },
        { code: "const c = `p-2 fill-violet-9 ${extra}`;", errors: [{ messageId: "violet" }] },
    ],
});
