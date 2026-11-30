import rule from "../rules/composer-client-import.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("composer-client-import", rule, {
    valid: [
        'import { normalizeDesign } from "@calibra/composer";',
        '"use client";\nimport type { DesignDocument } from "@calibra/composer";',
        '"use client";\nimport { useState } from "react";',
        'import "server-only";\nimport { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";',
    ],
    invalid: [
        { code: '"use client";\nimport { applyCommand } from "@calibra/composer";', errors: [{ messageId: "forbidden" }] },
        {
            code: '"use client";\nimport { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";',
            errors: [{ messageId: "forbidden" }],
        },
    ],
});
