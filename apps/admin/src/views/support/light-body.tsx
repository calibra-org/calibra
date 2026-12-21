import { type LightInline, parseLightMarkdown } from "@raayti/shared/light-markdown";
import { Fragment, type ReactNode } from "react";

import { cn } from "#/lib/utils";

/**
 * A support message body (`docs/support.md` §5 "Body format"): the shared light-markdown parser
 * turns the stored source into a node tree (never HTML), and this draws it in the panel's type.
 * Links are http(s) only (the parser's `safeHref`) and open in a new tab without a referrer.
 */
export function LightBody({ source, className }: { source: string; className?: string }) {
    const blocks = parseLightMarkdown(source);
    return (
        <div className={cn("flex flex-col gap-2 text-body leading-7 [overflow-wrap:anywhere]", className)}>
            {blocks.map((block, index) => {
                const key = `${block.type}-${index}`;
                if (block.type === "code_block") {
                    return (
                        <pre
                            key={key}
                            dir="ltr"
                            className="overflow-x-auto rounded-md bg-inset px-3 py-2 text-start font-mono text-meta leading-5"
                        >
                            <code>{block.text}</code>
                        </pre>
                    );
                }
                if (block.type === "quote") {
                    return (
                        <blockquote
                            key={key}
                            dir="auto"
                            className="whitespace-pre-wrap border-border-strong border-s-2 ps-3 text-muted-foreground"
                        >
                            {inline(block.children)}
                        </blockquote>
                    );
                }
                if (block.type === "list") {
                    const List = block.ordered ? "ol" : "ul";
                    return (
                        <List
                            key={key}
                            dir="auto"
                            start={block.ordered ? block.start : undefined}
                            className={cn("flex flex-col gap-1 ps-5", block.ordered ? "list-decimal" : "list-disc")}
                        >
                            {block.items.map((item, itemIndex) => (
                                // oxlint-disable-next-line react/no-array-index-key -- list items have no identity beyond their position in an immutable message
                                <li key={itemIndex}>{inline(item)}</li>
                            ))}
                        </List>
                    );
                }
                return (
                    <p key={key} dir="auto" className="whitespace-pre-wrap">
                        {inline(block.children)}
                    </p>
                );
            })}
        </div>
    );
}

function inline(nodes: LightInline[]): ReactNode {
    return nodes.map((node, index) => {
        switch (node.type) {
            case "strong":
                return (
                    <strong key={index} className="font-semibold">
                        {inline(node.children)}
                    </strong>
                );
            case "code":
                return (
                    <code key={index} dir="ltr" className="rounded-sm bg-inset px-1 font-mono text-meta">
                        {node.text}
                    </code>
                );
            case "link":
                return (
                    <a
                        key={index}
                        href={node.href}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        dir="ltr"
                        className="text-link underline-offset-4 hover:underline"
                    >
                        {node.text}
                    </a>
                );
            case "break":
                return <br key={index} />;
            default:
                return <Fragment key={index}>{node.text}</Fragment>;
        }
    });
}
