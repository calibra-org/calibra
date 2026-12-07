import Anthropic from "@anthropic-ai/sdk";

import type { McpSession } from "./mcp.ts";

/**
 * The model side of a task (`docs/mcp.md` §8.3): a manual tool-use loop with the Anthropic SDK over
 * the MCP server's tools, the way a host runs it. Adaptive thinking, no forced tool choice; at most
 * {@link MAX_TURNS} model turns and the task's time budget. The key comes from `ANTHROPIC_API_KEY`
 * only. No fallback model: a refusal or an API error is the gate model's result and fails the task.
 */

export const DEFAULT_MODEL = "claude-opus-5-5";
export const MAX_TURNS = 25;
export const TASK_TIMEOUT_MS = 180_000;
/** Structured tool output beyond this many characters is cut (hosts cap tool results too). */
const STRUCTURED_MAX = 20_000;

export interface ToolCall {
    name: string;
    args: Record<string, unknown>;
    isError: boolean;
    /** The text the model saw. */
    result: string;
    ms: number;
}

export interface RunOutcome {
    answer: string;
    calls: ToolCall[];
    turns: number;
    stopReason: string;
    error?: string;
    usage: { input: number; output: number };
    /** The whole conversation (redacted before it is written). */
    messages: Anthropic.MessageParam[];
    ms: number;
}

/** The host preamble before the server's instructions. */
function systemPrompt(instructions: string | undefined): string {
    return [
        "You are an assistant inside a chat app. The merchant connected their Raayti shop to you through the tools below (an MCP server).",
        "Use the tools to answer from the shop's real data; do not invent data. Keep the final answer short and in the merchant's language.",
        instructions ? `\nInstructions from the Raayti server:\n${instructions}` : "",
    ].join("\n");
}

/** The text a tool result shows the model: its text content, then its structured content. */
function resultText(result: { content?: unknown; structuredContent?: unknown }): string {
    const parts: string[] = [];
    if (Array.isArray(result.content)) {
        for (const block of result.content as Array<{ type?: string; text?: string }>) {
            if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
        }
    }
    if (result.structuredContent !== undefined) {
        const json = JSON.stringify(result.structuredContent);
        parts.push(`structuredContent: ${json.length > STRUCTURED_MAX ? `${json.slice(0, STRUCTURED_MAX)}…` : json}`);
    }
    return parts.join("\n") || "(empty result)";
}

/** Runs one prompt to a final answer. */
export async function runModel(opts: {
    anthropic: Anthropic;
    model: string;
    session: McpSession;
    prompt: string;
    timeoutMs?: number;
}): Promise<RunOutcome> {
    const started = Date.now();
    const deadline = started + (opts.timeoutMs ?? TASK_TIMEOUT_MS);
    const tools: Anthropic.Tool[] = opts.session.tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? "",
        input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
    }));
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: opts.prompt }];
    const calls: ToolCall[] = [];
    const usage = { input: 0, output: 0 };
    let answer = "";
    let stopReason = "none";
    let turns = 0;

    const outcome = (error?: string): RunOutcome => ({
        answer,
        calls,
        turns,
        stopReason,
        error,
        usage,
        messages,
        ms: Date.now() - started,
    });

    while (turns < MAX_TURNS) {
        if (Date.now() > deadline) return outcome("task time limit reached");
        turns += 1;
        let response: Anthropic.Message;
        try {
            response = await opts.anthropic.messages
                .stream(
                    {
                        model: opts.model,
                        max_tokens: 16_000,
                        thinking: { type: "adaptive" },
                        output_config: { effort: "high" },
                        system: systemPrompt(opts.session.instructions),
                        tools,
                        messages,
                    },
                    { timeout: Math.max(1_000, deadline - Date.now()) },
                )
                .finalMessage();
        } catch (error) {
            return outcome(`model request failed: ${error instanceof Error ? error.message : String(error)}`);
        }
        usage.input += response.usage.input_tokens;
        usage.output += response.usage.output_tokens;
        stopReason = response.stop_reason ?? "none";
        messages.push({ role: "assistant", content: response.content });
        answer = response.content
            .filter((block): block is Anthropic.TextBlock => block.type === "text")
            .map((block) => block.text)
            .join("\n")
            .trim();

        if (stopReason === "pause_turn") continue;
        if (stopReason === "refusal") return outcome("the model refused");
        if (stopReason === "max_tokens") return outcome("the model hit max_tokens");
        if (stopReason !== "tool_use") return outcome();

        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const block of response.content) {
            if (block.type !== "tool_use") continue;
            const args = (block.input ?? {}) as Record<string, unknown>;
            const callStarted = Date.now();
            let text: string;
            let isError: boolean;
            if (!opts.session.tools.some((tool) => tool.name === block.name)) {
                text = `Unknown tool ${block.name}.`;
                isError = true;
            } else {
                try {
                    const result = (await opts.session.client.callTool({ name: block.name, arguments: args })) as {
                        content?: unknown;
                        structuredContent?: unknown;
                        isError?: boolean;
                    };
                    text = resultText(result);
                    isError = result.isError === true;
                } catch (error) {
                    text = `Tool call failed: ${error instanceof Error ? error.message : String(error)}`;
                    isError = true;
                }
            }
            calls.push({ name: block.name, args, isError, result: text, ms: Date.now() - callStarted });
            results.push({ type: "tool_result", tool_use_id: block.id, content: text, is_error: isError || undefined });
        }
        messages.push({ role: "user", content: results });
    }
    return outcome(`stopped after ${MAX_TURNS} turns`);
}
