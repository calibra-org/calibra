import rule from "../rules/composer-lazy-boundary.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("composer-lazy-boundary", rule, {
    valid: [
        'import { FrameAgentMount } from "#/composer/editor/mounts/frame-agent-mount";',
        'import type { ShellProps } from "#/composer/editor/shell";',
        'const Shell = dynamic(() => import("#/composer/editor/shell"));',
        'import { Zone } from "#/composer/runtime/render-zone";',
        'import { manifestFor } from "@calibra/composer/registry";',
        'import "../../composer/editor/editor.css";',
    ],
    invalid: [
        { code: 'import EditorShell from "#/composer/editor/shell";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { createEditorStore } from "../editor/state/store";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { DndContext } from "@dnd-kit/core";', errors: [{ messageId: "forbidden" }] },
        { code: 'import { useEditor } from "@tiptap/react";', errors: [{ messageId: "forbidden" }] },
        { code: 'import StarterKit from "@tiptap/starter-kit";', errors: [{ messageId: "forbidden" }] },
        { code: 'export * from "#/composer/editor/protocol";', errors: [{ messageId: "forbidden" }] },
    ],
});
