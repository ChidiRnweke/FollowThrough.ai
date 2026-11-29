---
title: 'ADR 0055: Publish what an MCP host draws with a server-drawn SVG'
description: A draw.io diagram an MCP host creates or edits is published at once, with an SVG the server draws through draw.io's own viewer. In-app writes stay working revisions that the editor publishes.
---

## Status

Accepted. Builds on [ADR 0054](../0054-return-rendered-previews-to-mcp-hosts-as-image-content/),
which first drew draw.io on the server, and keeps ADR 0003 for in-app work.

## Context

A diagram write is a working revision. The user reviews it on the canvas and publishes it, and
publishing stores the SVG the editor exports (ADR 0003). Only a published diagram has a preview.
A document export refuses a diagram whose current revision is not published.

An MCP agent created eleven figures for one design note. Each one waited as a draft until the
user opened it in the app and published it by hand. Until then the gallery said "No preview yet",
and an export of the note failed. An MCP host has no canvas, so nobody can review its draft on
one.

Since ADR 0054 the server draws draw.io XML with draw.io's own viewer. It draws icons, the
`img/lib/…` pictures and the stencil shapes, as the editor does.

## Decision

- A write's origin decides its publication (`DiagramOrigin`):
  - A conversation writes a working revision. The user publishes it on the canvas, and the
    editor's export becomes the published SVG, as before.
  - An MCP client's `create_diagram`, `create_diagrams` and `edit_diagram` publish at once. The
    server draws the SVG with the viewer, embeds each picture, and cleans it with the same
    sanitizer that cleans the editor's export. The publish records a history revision, as a
    publish from the editor does.
- `create_diagrams` creates several diagrams in one project in one call, all or none. Every
  source is validated before any is drawn, and all are drawn in one browser page.
- Every write returns the revision it made and whether it is published. `read_project_diagram`
  reports a draw.io diagram's current and published revision and its published history. A
  current revision above the one a write returned shows that someone else changed the diagram.
- `edit_diagram` applies its `title` in the same write. Before, it accepted a title and dropped
  it.

## Consequences

- An MCP agent's diagram shows in the gallery and in notes, and exports include it, with no step
  in the app.
- There are two producers of a published SVG: the editor for in-app work and the server for MCP
  writes. Both are draw.io's own renderer, and one sanitizer checks both. The in-app publish
  stays in the browser, because it works offline (ADR 0003, local-first sync).
- A write from an MCP client starts a Chromium page, as `preview_diagram` does. The call waits for
  the drawing, within the 30-second budget the renderer already has.
- A source the viewer cannot draw fails the write, with the viewer's message.

## Evidence

- `src/lib/server/controllers/diagram-studio/controller.ts` holds `withPublication`,
  `createDiagrams` and the publication state in `readProjectDiagram`.
- `src/lib/server/services/deliverables/diagram-rendering.ts` holds `drawioSvg`.
- `create-diagram.spec.ts` checks that an MCP write publishes with the drawn SVG and a history
  revision, that a chat write stays a working revision, that a batch is all or none, that an
  edit applies its title, and that a read reports the publication state.
