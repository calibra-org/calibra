import rule from "../rules/borrowed-colour.js";

import { ruleTester } from "./helpers.js";

const err = (messageId, data) => [{ messageId, data }];

ruleTester.run("borrowed-colour", rule, {
    valid: [
        '<div className={cn("border-dashed", dragOver ? "border-drag-indicator bg-drop-target" : "border-border-subtle")} />',
        '<div className={cn(drop.over && "bg-drop-target outline-2 outline-drag-indicator outline-dashed")} />',
        /** The resting branch of a drag conditional may use any role. */
        '<div className={isDragActive ? "bg-drop-target" : "bg-selected"} />',
        /** A lifted row may take the hover wash, and focus styles are not drag styles. */
        '<div className={cn(isDragging && "bg-accent focus-visible:ring-ring")} />',
        /** `hover` and `popover` are not "over". */
        '<div className={cn(hovered && "bg-selected", popover ? "ring-ring" : "")} />',
        '<li className={cn(unread && "bg-unread")} />',
        '<span className="after:from-scroll-shadow after:to-transparent" />',
        /** A hairline that fades in and out is still a border. */
        '<div className="h-px bg-gradient-to-r from-transparent via-border-strong to-transparent" />',
        '<span className="text-inverse-danger hover:bg-danger-solid" />',
        '<p className="bg-warning-subtle text-warning" />',
        '<span className="bg-warning-solid text-warning-foreground" />',
        '<span aria-hidden="true" className="text-required">*</span>',
        '<span className="text-meta">*</span>',
        '<span className="text-danger">{error}</span>',
    ],
    invalid: [
        {
            code: '<div className={cn("border-dashed", dragOver ? "border-primary bg-selected" : "border-border-subtle")} />',
            errors: err("dragDrop", { utility: "border-primary" }),
        },
        {
            code: '<div className={cn(drop.over && "bg-selected outline-ring")} />',
            errors: err("dragDrop", { utility: "bg-selected" }),
        },
        {
            code: '<div className={cn(isDragging && "opacity-70 ring-2 ring-ring")} />',
            errors: err("dragDrop", { utility: "ring-ring" }),
        },
        {
            code: '<Icon className={isDragActive ? "text-link" : "text-muted-foreground"} />',
            errors: err("dragDrop", { utility: "text-link" }),
        },
        { code: '<li className={cn(unread && "bg-selected")} />', errors: err("unread", { utility: "bg-selected" }) },
        {
            code: '<span className={cn("size-1.5", item.unread ? "bg-primary" : "")} />',
            errors: err("unread", { utility: "bg-primary" }),
        },
        {
            code: '<span className="after:bg-gradient-to-l after:from-border dark:after:from-overlay" />',
            errors: [
                { messageId: "edgeShadow", data: { utility: "after:from-border", source: "border" } },
                { messageId: "edgeShadow", data: { utility: "dark:after:from-overlay", source: "overlay" } },
            ],
        },
        {
            code: '<Button className="text-danger-border hover:bg-danger-solid" />',
            errors: err("borderAsText", { utility: "text-danger-border" }),
        },
        {
            code: '<p className="rounded-md bg-warning-subtle px-3 text-warning-foreground" />',
            errors: err("solidForeground", { utility: "text-warning-foreground", tone: "warning" }),
        },
        {
            code: '<span aria-hidden="true" className="text-danger">*</span>',
            errors: err("requiredMarker", { utility: "text-danger" }),
        },
        {
            code: '<span className="text-muted-foreground"> * </span>',
            errors: err("requiredMarker", { utility: "text-muted-foreground" }),
        },
    ],
});
