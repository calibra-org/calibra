import { Palette } from "lucide-react";

import { registerPanel } from "../../registries";

import { ThemePanel } from "./theme-panel";

/**
 * Registers the theme panel in the editor's top bar (imported once by the shell for its side
 * effect). `ThemeLiveSync` is the live canvas preview the shell mounts for the whole session.
 */
registerPanel({ key: "theme", label: "composer.theme.panel.title", icon: Palette, Component: ThemePanel });

export { ThemeLiveSync } from "./live-sync";
