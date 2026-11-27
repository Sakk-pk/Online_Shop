<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Application architecture
- Retain TanStack file routes and TypeScript with a shared root shopping shell; the hosting runtime requires this routing structure.
- Keep external service requests in browser-side Axios modules with public configurable base URLs; localhost services belong to the shopper's device, not the SSR host.
- Use React Query client-only product queries rather than server loaders; independently hosted microservices must not be requested during SSR.
- Centralize cart state in React context and pure cart helpers, hydrating localStorage after mount; this prevents server/client markup mismatches and makes cart behavior testable.
- Keep opt-in preview products separate from live API data and reject them in order payload creation; development samples must never masquerade as real inventory or orders.
- Define all visual roles in the global semantic-token stylesheet and use shared design-system controls; this keeps the shopping pages consistent.
