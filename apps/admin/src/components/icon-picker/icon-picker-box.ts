/**
 * The picker's fixed box, shared by `IconPicker` and the loading placeholder `IconField` shows while
 * the picker's chunk downloads, so the popover never resizes. Kept out of `icon-picker.tsx` so the
 * field can read it without pulling the catalogue into a page.
 */
export const ICON_PICKER_BOX_CLASS = "h-[27rem] w-[min(22.5rem,calc(100vw-2rem))]";
