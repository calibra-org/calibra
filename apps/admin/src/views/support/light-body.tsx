import { blockDirection, type LightInline, type LightList, parseLightMarkdown } from "@raayti/shared/light-markdown";
import { Fragment, type ReactNode } from "react";

import { codeLabel } from "#/lib/support/code-label";
import { cn } from "#/lib/utils";

import { CodeCopyButton } from "./code-copy-button";

/**
 * A support message body (`docs/support.md` §5 "Body format"): the shared light-markdown parser
 * turns the stored source into a node tree (never HTML), and this draws it with the `light-body`
 * styles the ticket editor shares (`globals.css`), so a sent message looks as it did while it was
 * written. Every paragraph, quote and list item carries its own `dir` (the writer's choice or its
 * first letter); code is always left to right, with its language and a copy button. Links are
 * http(s) only (the parser's `safeHref`) and open in a new tab without a referrer.
 */
export function LightBody({ source, className }: { source: string; className?: string }) {
    const blocks = parseLightMarkdown(source);
    return (
        <div className={cn("light-body", className)}>
            {blocks.map((block, index) => {
                const key = `${block.type}-${index}`;
                switch (block.type) {
                    case "code_block":
                        return <CodeBlock key={key} lang={block.lang} text={block.text} />;
                    case "quote":
                        return (
                            <blockquote key={key} dir={blockDirection(block) ?? undefined}>
                                {inline(block.children)}
                            </blockquote>
                        );
                    case "list":
                        return <ListBlock key={key} list={block} />;
                    case "paragraph":
                        return (
                            <p key={key} dir={blockDirection(block) ?? undefined}>
                                {inline(block.children)}
                            </p>
                        );
                }
            })}
        </div>
    );
}

function CodeBlock({ lang, text }: { lang: string | null; text: string }) {
    const label = codeLabel(lang);
    return (
        <div className="lb-code" dir="ltr">
            {label === null ? (
                <CodeCopyButton text={text} />
            ) : (
                <div className="lb-code-head">
                    <span>{label}</span>
                    <CodeCopyButton text={text} />
                </div>
            )}
            <pre>
                <code>{text}</code>
            </pre>
        </div>
    );
}

/** A list's direction follows its first item, so the list box sits where its first marker does. */
function ListBlock({ list }: { list: LightList }) {
    const List = list.ordered ? "ol" : "ul";
    const first = list.items[0];
    return (
        <List dir={first ? (blockDirection(first) ?? undefined) : undefined} start={list.ordered ? list.start : undefined}>
            {list.items.map((item, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- list items have no identity beyond their position in an immutable message
                <li key={index} dir={blockDirection(item) ?? undefined}>
                    {inline(item.children)}
                    {item.list ? <ListBlock list={item.list} /> : null}
                </li>
            ))}
        </List>
    );
}

function inline(nodes: LightInline[]): ReactNode {
    return nodes.map((node, index) => {
        switch (node.type) {
            case "strong":
                return <strong key={index}>{inline(node.children)}</strong>;
            case "code":
                return (
                    <code key={index} dir="ltr">
                        {node.text}
                    </code>
                );
            case "link":
                return (
                    <a key={index} href={node.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr">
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
