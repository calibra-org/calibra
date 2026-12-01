import rule from "../rules/no-panel-kit-in-web.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("no-panel-kit-in-web", rule, {
    valid: [
        'import { cn } from "@raayti/shared";',
        'import { Button } from "#/components/button";',
        'import type { Product } from "@raayti/sdk";',
    ],
    invalid: [
        { code: 'import { Button } from "@raayti/panel-kit";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { Dialog } from "@raayti/panel-kit/dialog";', errors: [{ messageId: "forbidden" }] },
        { code: 'export * from "@raayti/panel-kit";', errors: [{ messageId: "forbidden" }] },
    ],
});
