# MCP Server Guide — DesignMedia

DesignMedia includes a standard **Model Context Protocol (MCP)** server over `stdio` JSON-RPC 2.0 at:

`C:\Users\gonca\Projects\DesignMedia\mcp\kuro-mcp.js`

It lets external AI assistants (**Claude Desktop**, **Claude Code**, **Cursor**, **Windsurf**, **Antigravity**) query your saved design taste, inspect collections, and save new links or notes directly into your local vault.

---

## Available MCP Tools

| Tool | Description | Arguments |
| :--- | :--- | :--- |
| `kuro_search` | Search your local vault by keyword, tag, category, platform, or hex color | `query` (required), `limit` (default 15) |
| `kuro_list_collections` | List all collections with their IDs and item counts | *(none)* |
| `kuro_get_collection_items` | Return all saved references inside a specific collection | `collectionId` (required) |
| `kuro_save_link` | Wrap and cache a social/web URL into DesignMedia *(requires app running)* | `url` (required), `collectionId` |
| `kuro_add_note` | Save a design note or UI prompt into a collection *(requires app running)* | `title`, `description`, `tags[]`, `collectionId` |

> **Offline Read Support**: `kuro_search`, `kuro_list_collections`, and `kuro_get_collection_items` automatically fall back to reading `data/vault.json` directly even if the DesignMedia desktop app is closed.

---

## Setup in AI Clients

You can copy the exact JSON directly from **Settings → MCP Server → Copy Config**, or paste:

```json
{
  "mcpServers": {
    "designmedia": {
      "command": "node",
      "args": [
        "C:\\Users\\gonca\\Projects\\DesignMedia\\mcp\\kuro-mcp.js"
      ]
    }
  }
}
```

### Testing via CLI
You can verify the MCP server responds to `tools/list` in PowerShell/CMD:
```cmd
cmd /c 'echo {"jsonrpc":"2.0","id":1,"method":"tools/list"} | node mcp\kuro-mcp.js'
```
