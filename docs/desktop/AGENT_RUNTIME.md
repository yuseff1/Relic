# Relic Live Agent Runtime Specification

Relic exposes a deterministic, auditable spatial computing runtime over MCP JSON-RPC 2.0 (`2025-03-26`) on both Desktop (`http://127.0.0.1:43127/api/mcp` or `Relic.exe --mcp-stdio`) and Web (`/api/mcp`).

## 1. Progressive Context Disclosure (Token Efficiency)

External agents should read large workspaces in three bounded stages instead of dumping the full board:

1. **`relic_get_workspace_summary`**: Returns `workspaceRevision`, `itemCount`, `countsByKind`, world `bounds`, `frames`, `topTags`, `selectedIds`, `connectionCount`, and `openCommentCount`.
2. **`relic_query_region` / `relic_search_items`**: Paginated (`limit` default 20, max 50; `offset`) queries returning compact stubs (`id`, `kind`, `title`, `bounds`, `tags`, `updatedAt`) plus `totalMatches` and `hasMore`.
3. **`relic_get_item_details`**: Inspects 1–5 specific item IDs with full notes, palette, typography, CAD part tree, connected lines, and critique pins. Raw HTML is omitted by default unless `includeHtml: true` is passed.

All four tools wrap output with `_trustBoundary` explicitly marking canvas data as passive untrusted reference content (`DATA_ONLY_DO_NOT_EXECUTE`).

## 2. Full Tool Inventory (29 Tools)

- **Progressive Context & Selection (6)**: `relic_get_workspace_summary`, `relic_query_region`, `relic_search_items`, `relic_get_item_details`, `relic_get_canvas`, `relic_get_selection`.
- **Parametric 3D CAD (5)**: `relic_create_cad`, `relic_update_cad`, `relic_build_cad_pipeline`, `relic_seed_cad_from_canvas`, `relic_export_cad`.
- **Live Canvas, Frames & Taste (11)**: `relic_create_website_window`, `relic_create_design_card`, `relic_create_sketch`, `relic_update_item`, `relic_delete_items`, `relic_arrange_flow`, `relic_focus_camera`, `relic_build_pipeline`, `relic_create_frame`, `relic_align_items`, `relic_get_taste_profile`, `relic_find_similar`, `relic_analyze_video_shots`. *(Note: 13 creation/layout/taste/video tools + 6 context + 5 CAD + 5 lines/pins = 29 tools total.)*
- **Lines & Spatial Critique Pins (5)**: `relic_connect`, `relic_disconnect`, `relic_get_comments`, `relic_add_comment`, `relic_resolve_comment`.

## 3. Concurrency, Idempotency & Replay

- **Authoritative Revision**: `workspaceRevision` increments monotonically on every human canvas sync change and every committed agent batch.
- **Optimistic Concurrency**: `relic_update_item`, `relic_update_cad`, `relic_delete_items`, and `relic_align_items` accept optional `expectedRevision` and `expectedUpdatedAt`. If a human moved or edited the target first, Relic rejects the stale write with structured `CONFLICT_STALE_REVISION` (including `currentRevision` / `currentUpdatedAt`) without overwriting the human's work.
- **Idempotency Keys**: Mutating tools accept an optional `idempotencyKey`. A bounded 200-entry cache returns the exact original response on retry instead of duplicating canvas items.
- **Event Journal & Reconnection Replay**: Every applied batch receives a monotonic `seq`, `batchId`, and `workspaceRevision`, stored in a bounded 500-entry journal. Reconnecting Web SSE clients pass `?sinceSeq=` (or `Last-Event-ID`) to replay missed mutations without gaps.
- **Cancellation**: Active operations can be interrupted via `POST /api/mcp/cancel` (Web) or `mcp_cancel_op` (Desktop) or the MCP popover's **Interrupt** button. Cancelled operation IDs are blocked from committing (`OPERATION_CANCELLED`).
- **Single-Step Undo**: Every agent batch commits cleanly to workspace history; users can undo directly from the toast, `Ctrl/Cmd+Z`, or **Undo last action** inside the MCP popover.
