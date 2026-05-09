# UI Optimization Progress

Last updated: 2026-05-08

## Current Status

The web UI optimization has reached the first complete pass across all current `app` pages.

The main cleanup goal for this pass was to make the application visually consistent by replacing older ad hoc Tailwind styling with the local UI component system and semantic design tokens.

## Completed Scope

The following pages have been reviewed and brought into the current visual style:

| Area | Page | Status |
| --- | --- | --- |
| Home | `/` | Completed |
| Auth | `/login` | Completed |
| Chat | `/chat` | Completed |
| Knowledge | `/knowledge` | Completed |
| Knowledge detail | `/knowledge/[id]` | Completed |
| Workspace | `/workspace` | Completed |
| Workspace detail | `/workspace/[id]` | Completed |
| Usage | `/usage` | Completed |
| Prompt templates | `/prompts` | Completed |
| Sources | `/sources` | Completed |
| RAG evals | `/rag-evals` | Completed |
| RAG eval detail | `/rag-evals/[id]` | Completed |
| RAG eval run detail | `/rag-evals/runs/[runId]` | Completed |

## What Changed

- Replaced older direct color utilities such as `zinc`, `blue`, and `red` page styling with semantic tokens such as `muted`, `primary`, and `destructive`.
- Standardized page surfaces around the existing local UI primitives:
  - `Card`
  - `Table`
  - `Button`
  - `Input`
  - `Badge`
- Unified detail-page navigation with icon-and-text back links.
- Improved form consistency across workspace invitations, RAG eval sample creation, and RAG tuning controls.
- Standardized status presentation for roles, sync state, eval hits, and destructive actions.
- Fixed production build blockers discovered during verification:
  - Replaced unsupported `lucide-react` icon import `Github` with `GitBranch`.
  - Wrapped `useSearchParams` usage in `Suspense` for knowledge pages to satisfy Next.js production build requirements.

## Verification

Production build was run successfully:

```bash
pnpm --filter @infra/web build
```

Result: build passed.

Known warning:

```text
Invalid next.config.mjs options detected:
Unrecognized key(s) in object: 'outputFileTracingRoot'
```

This warning does not currently block the web build, but it should be cleaned up before deployment hardening.

## Current Visual Baseline

The app now has a consistent operational SaaS style:

- Dense, work-focused layouts.
- Reusable component surfaces instead of custom one-off containers.
- Restrained color use with semantic status signals.
- Tables and side panels optimized for scanning.
- Detail pages aligned with list pages.

## Remaining Work

Recommended next pass:

1. Remove or update the unsupported `outputFileTracingRoot` key in `apps/web/next.config.mjs`.
2. Run the app in browser and inspect core flows at desktop and mobile widths:
   - login
   - upload document
   - open knowledge detail
   - create and run RAG eval
   - manage workspace members
   - configure data source
3. Add small loading and empty-state polish where data is fetched client-side.
4. Consider extracting repeated page header and error banner patterns into shared components.
5. If this UI is going to production, add smoke tests for navigation and major actions.

## Files Touched In This Pass

- `apps/web/app/workspace/[id]/page.tsx`
- `apps/web/app/knowledge/[id]/page.tsx`
- `apps/web/app/knowledge/page.tsx`
- `apps/web/app/rag-evals/[id]/page.tsx`
- `apps/web/app/rag-evals/runs/[runId]/page.tsx`
- `apps/web/app/sources/page.tsx`

