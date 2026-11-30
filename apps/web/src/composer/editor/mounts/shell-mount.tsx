"use client";

import dynamic from "next/dynamic";

import type { ShellProps } from "../shell";

/**
 * Loads the editor shell lazily (`/__editor` only): the shell, dnd-kit, the package's validator and
 * every panel live in this one dynamic chunk. This file carries no editor code itself.
 */
const Shell = dynamic(() => import("../shell"), { ssr: false });

export function EditorShellMount(props: ShellProps) {
    return <Shell {...props} />;
}
