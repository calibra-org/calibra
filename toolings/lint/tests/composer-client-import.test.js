import rule from "../rules/composer-client-import.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("composer-client-import", rule, {
    valid: [
        'import { normalizeDesign } from "@raayti/composer";',
        '"use client";\nimport type { DesignDocument } from "@raayti/composer";',
        '"use client";\nimport { useState } from "react";',
        'import "server-only";\nimport { BAZAAR_MANIFEST } from "@raayti/composer/bazaar";',
    ],
    invalid: [
        { code: '"use client";\nimport { applyCommand } from "@raayti/composer";', errors: [{ messageId: "forbidden" }] },
        {
            code: '"use client";\nimport { BAZAAR_MANIFEST } from "@raayti/composer/bazaar";',
            errors: [{ messageId: "forbidden" }],
        },
    ],
});
