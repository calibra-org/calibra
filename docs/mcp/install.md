# Connect an AI app to a Raayti shop: install snippets

Install snippets for every MCP client Raayti supports. The Persian guide for merchants is [`merchant-guide.fa.md`](merchant-guide.fa.md); the design is [`../mcp.md`](../mcp.md). The dashboard's AI page (`https://dashboard.raayti.com/<shop>/ai`) shows the same snippets with the shop's own server address filled in. They come from `apps/admin/src/views/ai/connect/connect-snippets.ts`; change both together.

## The server

| | |
|---|---|
| MCP endpoint | `https://mcp.raayti.com/mcp` (staging: `https://mcp.staging.raayti.com/mcp`; a spin: `just spin-url mcp`) |
| Transport | Streamable HTTP only. There is no stdio or npm package. |
| Sign-in | OAuth 2.1 with PKCE. The client discovers everything from the server's `401` (protected resource metadata, then `https://mcp.raayti.com/.well-known/oauth-authorization-server`). Claude registers through a client ID metadata document; other clients may use dynamic registration. |
| Scopes | `shop:read`, or `shop:read shop:write` for read-write. The member picks one shop and the access level on Raayti's consent page; access never goes above the member's role. |
| Personal token | `raayti_mpt_…`, created on the dashboard's AI page. It works for one shop at the access level chosen when it was made, and is shown only once. |

Sign-in (OAuth) is the default for every client. Use a personal token only where a client cannot sign in, such as a script or a CI job.

## The token rule

**A personal token never goes into a file, a command line or a chat.** Every snippet below reads it from the `RAAYTI_MCP_TOKEN` environment variable, or from the client's own secret prompt. Set the variable once in your shell profile:

```bash
# ~/.bashrc or ~/.zshrc
export RAAYTI_MCP_TOKEN="raayti_mpt_…"
```

```powershell
# Windows (PowerShell); open a new terminal afterwards
setx RAAYTI_MCP_TOKEN "raayti_mpt_…"
```

A desktop app reads the variable only if it was started after the variable was set. On macOS, an app started from the Dock does not read `~/.zshrc`, so start it from a terminal (for example `open -a Cursor`) or use the sign-in snippet instead.

If a token leaks, revoke it on the dashboard's AI page (the «توکن‌های شخصی» tab). It stops working at once.

## Claude (claude.ai, Claude Desktop, Claude mobile)

Sign-in only; custom connectors take no token.

1. Open **Settings › Connectors** and click **Add custom connector**.
2. Name: `Raayti`. Remote MCP server URL: `https://mcp.raayti.com/mcp`. Click **Add**, then **Connect**.
3. Raayti's consent page opens: pick the shop and the access level, then «اجازه دادن».

A connector added once is available in Claude on the web, on the desktop and on mobile.

## Claude Code

Sign-in:

```bash
claude mcp add --transport http --scope user raayti https://mcp.raayti.com/mcp
```

Then run `/mcp` in Claude Code, select `raayti` and choose **Authenticate**. `--scope user` makes the server available in every folder; use `--scope project` to add it to one project's `.mcp.json` instead.

Personal token, in the project's `.mcp.json` (Claude Code expands `${…}` from the environment, so the file holds no secret):

```json
{
  "mcpServers": {
    "raayti": {
      "type": "http",
      "url": "https://mcp.raayti.com/mcp",
      "headers": { "Authorization": "Bearer ${RAAYTI_MCP_TOKEN}" }
    }
  }
}
```

### The Claude Code plugin

`apps/mcp/plugin` is a Claude Code plugin named `raayti`: the same server entry (URL from `${RAAYTI_MCP_URL:-https://mcp.raayti.com/mcp}`, token from `${RAAYTI_MCP_TOKEN}`) plus the `raayti-shop-ops` skill, which teaches Rial and Toman, Jalali dates, the preview-then-apply flow and the error codes. It is not published to a marketplace yet; to try it from a checkout of this repository:

```bash
export RAAYTI_MCP_TOKEN="raayti_mpt_…"     # in your shell profile, as above
claude --plugin-dir apps/mcp/plugin
```

## ChatGPT

Sign-in only. ChatGPT connects to MCP servers through developer mode, which is not available on every plan.

1. Open **Settings › Apps & Connectors › Advanced settings** and turn on **Developer mode**.
2. In **Apps & Connectors**, click **Create**. Name: `Raayti`. MCP server URL: `https://mcp.raayti.com/mcp`. Authentication: **OAuth**.
3. Approve the connection on Raayti's consent page.

## Cursor

Sign-in, in `~/.cursor/mcp.json` (or `.cursor/mcp.json` inside one project):

```json
{
  "mcpServers": {
    "raayti": { "url": "https://mcp.raayti.com/mcp" }
  }
}
```

Then open **Settings › MCP** and click **Connect** next to `raayti`. The dashboard also offers a one-click install link (`cursor://anysphere.cursor-deeplink/mcp/install?name=raayti&config=…`).

Personal token:

```json
{
  "mcpServers": {
    "raayti": {
      "url": "https://mcp.raayti.com/mcp",
      "headers": { "Authorization": "Bearer ${env:RAAYTI_MCP_TOKEN}" }
    }
  }
}
```

## VS Code (GitHub Copilot agent mode)

Sign-in:

```bash
code --add-mcp '{"name":"raayti","type":"http","url":"https://mcp.raayti.com/mcp"}'
```

When VS Code asks to sign in, click **Allow**. The server is available in Copilot Chat's **Agent** mode.

Personal token, in `.vscode/mcp.json`. Either read it from the environment:

```json
{
  "servers": {
    "raayti": {
      "type": "http",
      "url": "https://mcp.raayti.com/mcp",
      "headers": { "Authorization": "Bearer ${env:RAAYTI_MCP_TOKEN}" }
    }
  }
}
```

or let VS Code ask for it once and keep it in its own secret storage (the form the dashboard shows):

```json
{
  "inputs": [{ "type": "promptString", "id": "raayti-token", "description": "Raayti MCP token", "password": true }],
  "servers": {
    "raayti": {
      "type": "http",
      "url": "https://mcp.raayti.com/mcp",
      "headers": { "Authorization": "Bearer ${input:raayti-token}" }
    }
  }
}
```

## Codex (CLI and the VS Code extension)

Sign-in; the second command opens the browser:

```bash
codex mcp add raayti --url https://mcp.raayti.com/mcp
codex mcp login raayti
```

Personal token:

```bash
codex mcp add raayti --url https://mcp.raayti.com/mcp --bearer-token-env-var RAAYTI_MCP_TOKEN
```

The Codex CLI and the Codex extension for VS Code share this configuration.

## Other clients

Any MCP client that speaks Streamable HTTP works: point it at `https://mcp.raayti.com/mcp` and let it sign in, or send `Authorization: Bearer <token>` with the token taken from `RAAYTI_MCP_TOKEN`. Clients that send a browser `Origin` must be on the server's allowed list (`claude.ai`, `chatgpt.com`, `www.cursor.com`, `vscode.dev`, `insiders.vscode.dev`); clients that send no `Origin` (CLIs, servers) are fine.

## Disconnecting

- One app or token: the dashboard's AI page, «قطع اتصال» on the app or «لغو» on the token. The next request from that app is refused.
- Every connection in the shop (owner only, after confirming identity): «قطع همهٔ اتصال‌ها» on the same page.
- Pausing AI for the whole shop without disconnecting anything (owner only): the switch on the AI policy page (`/ai/policy`).
- In the client, also remove the server (`claude mcp remove raayti`, `codex mcp remove raayti`, delete the entry from `mcp.json`, or remove the connector in Claude or ChatGPT) and unset `RAAYTI_MCP_TOKEN`.

Raayti also ends a connection by itself when the member leaves the shop or is demoted, when the account's password changes or the account is deactivated, and after 90 days without use.
