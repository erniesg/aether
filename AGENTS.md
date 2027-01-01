# AGENTS.md

Product identity and behavior contract for any agent (human or AI) working in this repo.

## Product identity

aether is a **creator-first canvas tool**. The primary product surface is a canvas and the creative loop around it: gathering references, composing an input set, generating and editing on the canvas, fanning out to linked variants, and exporting a pack. The canvas is where creators make things; rails exist to feed the canvas.

aether is **not** an operator workbench, admin dashboard, pipeline inspector, or run-history console. Signals and references are _material for creation_, not the product destination. If a view looks like it could double as an internal ops dashboard, it is in the wrong repo.

Aether is also an **optional downstream visual-composition consumer** of the Ernie.SG and Struct publication path. Struct owns source-neutral semantic structure, stable IDs, integrity, recovery, and deterministic XHTML/reflowable EPUB packaging. Ernie.SG owns source acquisition and reconstruction, editorial revisions and approval, authenticated export/release records, validation, public delivery, and source-specific recovery wording. Aether owns only visual composition, explicit visual overrides, print/social/motion derivatives, renderer profiles, preflight, and derivative manifests.

This downstream boundary is a documented target, not current runtime behavior. The current prototype has Convex workspace/run state and PNG-ZIP export; it has no Struct import, `CreativeGraph`, print profile/preflight, or durable target derivative manifest. Never describe documentation, a branch, or local validation as an implementation or release.

## UI direction

- **Creator-facing, not admin-facing.** Show creators what they need when they need it — not every control, diagnostic, and endpoint at once.
- **Artifact-first review.** Pipelines expose thumbnails, clips, grouped ideas, and generated outputs. Raw payloads, ids, traces, and health checks go in a disclosed debug drawer (`?debug=1`), never in the primary surface.
- **One stable context, one current action.** Reveal advanced knobs only when the active step genuinely needs them.
- **No generic left-builder / right-inspector / bottom-run-stack shells.** That template is what operator consoles look like. aether is a creative substrate, not a runbook.

## Product vocabulary

- **Prefer:** canvas, formats, variants, references, clusters, ideas, assets, brief, generation, layout, scene, render, capability, skill, workflow.
- **Avoid in user-facing copy unless explicitly requested:** control plane, cockpit, operator, workbench, run builder, run inspector, pipeline, dashboard.

## Canonical creator loop

1. Ingest references, brand, product facts, brief, output targets into the left rail.
2. Compose a multimodal input set from selected refs + constraints.
3. Ask the canvas to generate from that input set via the prompt composer at the bottom.
4. Promote a result into a key visual; apply precise edits on the canvas.
5. Pin a Claude-driven action as a reusable capability so it rejoins the toolbar.
6. Fan the key visual out to linked multiformat artboards (global edits propagate, local overrides stay scoped).
7. Approve and export the pack with full provenance.

Every rail, toolbar, overlay, and right-rail entry must make sense in service of this loop. If it doesn't, it probably belongs in a different surface.

## Research surface contract

Research is the market / competitor / taste-discovery loop. It is not brand ingest or product fact ingest.

- Rails seed and steer research through keywords, hashtags, accounts, competitors, source links, and source platforms.
- Canvas lenses review research artifacts, labelled clusters, and moodboard directions.
- Canvas artifacts are only promoted material: selected references, selected clusters, moodboards, key visuals, and variants.
- Do not route research into a dashboard, scrape console, wizard, or separate page. Keep it in the single synthesis shell.

## Hard rules (mirror of CLAUDE.md — keep in sync)

1. Single synthesis-shell workspace; never route-split.
2. Canvas is the substrate.
3. Strict UI taxonomy: `input | output | tool | navigation | metadata` — no mixing.
4. Prompt composer stays at the bottom with explicit scope.
5. Progressive disclosure default (icon + short chip, expand on click).
6. Restraint over labels — layout carries meaning, not walls of text.
7. Provider-agnostic AI. No default image or video model hardcoded.
8. Typed provenance on every action.
9. Graph-first persistence.
10. Test what changed, then check the real result. The owner is asked only about money, outside messages, legal wording and deleting the only copy.
11. Aether is optional and downstream; it owns visual composition and derivatives, not source semantics, editorial approval, or public delivery.
12. Canonical Struct text is read-only in Aether; semantic corrections return upstream as a new approved revision.
13. A-REQ and A-ACT stay inactive and fail closed; planning approval never authorizes outreach, activation, deployment, or printer submission.

## Implementation notes

- Preserve the Next.js + Cloudflare Workers + Convex architecture unless the user explicitly asks for a structural change.
- When asked to "expose" or "inspect" a pipeline, default to artifact-first review, not a generic dashboard.
- Every workspace object has three forms: _compact rail_ (idle), _expanded in shell_ (focus), _canvas form_ (making). If a concept has no canvas form (e.g. an export pack preview), its expansion is a dedicated lens inside the same shell, not a new route.
- Provider adapters and capability definitions are modules with clear contracts, unit tests, and zero cross-dependencies — so they can be worked on in parallel without stomping each other.
- A future Struct consumer must use only an exact-pinned public bytes decoder and verified stable-ID references. Do not copy canonical text into Aether state, expose editable composition before authenticated import and actor/workspace authorization complete, or silently promote prototype `asset`, `exportPack`, or `manifest.json` data into target contract types.

## More project notes

Moved here from CLAUDE.md so that every tool reads the same rules.

Implementation guardrails for agents working in aether. Read [AGENTS.md](./AGENTS.md) first; it is the canonical product identity and behavior contract.

### Product boundary

aether is a creator-first canvas. References, research, generation, editing, linked variants, and export all serve one creative loop inside a single synthesis shell. Do not turn supporting automation or provenance into an operator dashboard, run console, wizard, or separate product surface.

Aether is an optional downstream visual-composition consumer of approved Ernie.SG output through a verified, exact-pinned public Struct boundary. It does not own source acquisition or reconstruction, canonical text or semantics, editorial approval, deterministic XHTML/reflowable EPUB, or public research delivery. The current prototype does not implement that import/release boundary; target prose must remain explicitly future-facing.

### Hard rules

Keep this list in sync with `AGENTS.md`.

1. Single synthesis-shell workspace; never route-split.
2. Canvas is the substrate.
3. Strict UI taxonomy: `input | output | tool | navigation | metadata` — no mixing.
4. Prompt composer stays at the bottom with explicit scope.
5. Progressive disclosure default (icon + short chip, expand on click).
6. Restraint over labels — layout carries meaning, not walls of text.
7. Provider-agnostic AI. No default image or video model hardcoded.
8. Typed provenance on every action.
9. Graph-first persistence.
10. Test what changed, then check the real result. The owner is asked only about money, outside messages, legal wording and deleting the only copy.
11. Aether is optional and downstream; it owns visual composition and derivatives, not source semantics, editorial approval, or public delivery.
12. Canonical Struct text is read-only in Aether; semantic corrections return upstream as a new approved revision.
13. A-REQ and A-ACT stay inactive and fail closed; planning approval never authorizes outreach, activation, deployment, or printer submission.

### Architecture and versions

| Layer | Current choice |
|---|---|
| Web | Next.js 15.5 App Router, React 19, TypeScript |
| Canvas | tldraw 4.5 |
| State and storage | Convex |
| AI and media | Provider contracts and adapters under `lib/providers/` |
| Deployment | OpenNext on Cloudflare Workers via `wrangler.jsonc` |
| Testing | Vitest, React Testing Library, Playwright |

Provider and capability modules must have clear contracts, unit or contract tests, and no cross-adapter dependencies. Model choice belongs in environment/configuration or an explicit request hint.

### Commands

```bash
## local development
cp .dev.vars.example .dev.vars
npm install
npm run convex:dev
npm run dev

## validation
npm run typecheck
npm test
npm run build
npm run test:e2e

## Cloudflare preview and deployment
npm run preview
npm run cf-typegen
npm run deploy:stg
npm run deploy:prod
```

Use focused tests while iterating and run the appropriate broad gate before merge. A creator-facing change also needs a human check of the real workspace interaction.

### Repository structure

```text
app/
  workspace/[wsId]/     primary synthesis shell
  auto-mode/            supporting automation entry point
  inspect/[campaignId]/ disclosed run/provenance view
  api/                   server-side capability routes
components/
  canvas/               tldraw canvas, lenses, and shapes
  rail/                 creator input sections
  composer/             scoped prompt composer
  workspace/            shell composition
  capability/           capability UI
lib/
  providers/            image, video, reference, segmentation, spatial,
                        clustering, and publisher adapters
  capability/           capability contracts and registry
  agent/                tool-use orchestration
  canvas/               canvas helpers
convex/                 schema, graph persistence, actions, and storage
tests/                  unit, component, contract, and end-to-end coverage
docs/                   maintained guidance plus clearly marked historical records
```

`open-next.config.ts`, `wrangler.jsonc`, and `next.config.ts` are the live deployment/runtime configuration. Do not document nonexistent paths or duplicate fast-changing schema details; link to the source instead.

### Implementation discipline

- Start from explicit acceptance criteria and the smallest verifiable change.
- Preserve the single shell and product vocabulary in creator-facing copy.
- Keep raw payloads, IDs, traces, and health checks behind `?debug=1` or a disclosed diagnostic view.
- Every workspace object should have a compact rail form, a focused shell form, and a canvas form. If it cannot have a canvas form, use a lens in the same shell.
- Add provenance when adding a mutation; do not bolt it on later.
- Keep provider adapters isolated so separate slices can land without cross-dependency conflicts.
- Keep future Struct imports behind authenticated actor/session/workspace authorization. Import, read, edit, release, and asset access are separate permissions; unauthorized and cross-workspace access must fail before domain or storage access.
- Do not silently migrate current `asset`, `exportPack`, `manifest.json`, workspace, or PNG-ZIP data into future import, `CreativeGraph`, or derivative-manifest types.
- Commit coherent slices with conventional prefixes such as `feat:`, `fix:`, `test:`, `docs:`, and `chore:`. Credit the agents that did the work, one `Co-Authored-By: <model> (<effort> effort) <vendor noreply address>` line each.
- Do not force-push `main`. Use isolated worktrees for parallel or risky work.

### Secrets and generated files

- Local settings live in `.dev.vars`; never commit credentials.
- `outputs/` is generated and ignored. It can contain large media, traces, browser profiles, or tokens and must not be used as a source directory.
- Commit only small, intentional fixtures under the relevant test or documentation path.
- Treat historical handoffs as evidence, not as current operating instructions. Current behavior belongs in the root docs and maintained files under `docs/`.
