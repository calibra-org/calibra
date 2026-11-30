"use client";

import type { Slide } from "@calibra/composer";

import { registerField } from "../../registries";

import { SlidesField } from "./slides-field";

/**
 * Registers the `slides` field control (banner sections). Imported once by the editor shell for its
 * side effect; the settings panel then finds the control through `fieldControl("slides")`.
 */
registerField<Slide[]>("slides", SlidesField);

export { CanvasImageDrop } from "./canvas-drop";
export { SlidesField };
