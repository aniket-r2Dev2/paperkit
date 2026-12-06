# Paperkit PDF editor design

Status: implementation in stages. This document is a target design, not a claim of complete feature parity.

## Product direction

Build one local document workspace with a top editing toolbar, a central page canvas, page navigation, contextual object properties and one undo/redo history. Desktop uses a broad canvas and compact controls; phones stack controls and keep the page within the viewport. Use Paperkit's system light/dark theme, blue actions, visible keyboard focus and white document pages. Keep numeric controls as an accessible alternative to dragging.

## Layout specification

| Region | Contents | Behavior |
| --- | --- | --- |
| Document bar | Filename, page selector, previous/next | Keep edits across page navigation; render one large page at a time |
| Editing toolbar | Text, images, shapes, annotations, links, forms, signatures | Group by action; only offer implemented tools |
| Page canvas | Actual PDF render, selected object outlines, resize handle | Select, move and resize session objects; selection outlines never export |
| Object actions | Duplicate, delete, undo, redo | All content changes invalidate old downloads |
| Properties | Content, page, position, size and applicable style | Labeled keyboard-accessible fields remain available |
| Export | Preview and download | Render actual output; preserve original document and block invalid edits |

## Capability inventory and delivery order

Reference: https://www.sejda.com/pdf-editor (reviewed 6 December 2026). The comparison covers the editor, not every separate conversion tool on the site. Functional equivalence is the target; branding and implementation stay original.

| Capability family | Paperkit baseline | Planned work |
| --- | --- | --- |
| Visual editing | Numeric overlay placement, exported preview | Stage 1: selectable canvas objects, drag/resize, page navigation, duplicate and redo |
| Text | Single-line Helvetica overlays | Stage 2: multiline, explicit typography, Unicode fonts, alignment; evaluate a genuine content-editing engine for existing text and find/replace |
| Images | Add PNG/JPEG overlays | Drag/resize session images; later replace/remove original image objects and stamps |
| Markup | Rectangle/ellipse outlines, highlights, strike-through | Fill colors, line/arrow, underline, freehand and text-selection anchoring |
| Whiteout | None | Opaque cover with clear distinction from secure content removal |
| Links | Add web/page links; separate existing-link editor | Unified link selection; email/phone actions, repeat placement |
| Comments | Add notes; separate standalone-note editor | Unified comment sidebar; replies, popups, rich text |
| Forms | Separate text/checkbox/radio filling | Create/edit fields, multiline/dropdown, tab order, field detection and signature boxes |
| Signatures | Separate type/draw/upload | Unified placement, multiple signatures, optional camera capture |
| Page operations | Separate organize, crop, rotate, merge tools | Shared document transaction model and history |
| Document creation | File input | Blank document, insert pages, attachments |
| Integrations | Local files only | Explicitly optional cloud import/export, public form sharing; requires a separate privacy/auth design |
| Recovery | Session memory only | Optional user-controlled recovery must not silently persist private documents |

## Stages

1. Visual canvas and editing history on the existing verified export engine. Retain all existing controls and regression tests.
2. Rich overlay tools and unified forms/signatures/links/comments. Each integration must share one document state rather than repeatedly flattening exports.
3. Genuine existing-content editing and find/replace. Evaluate engines against embedded/subset fonts, ligatures, rotated text, RTL, images, clipping, transparency and licensing. White rectangles with replacement text do not satisfy this requirement.
4. Advanced form creation, attachments, stamps and explicitly authorized optional integrations. OCR remains a separately scoped scan workflow.

## Architecture and safeguards

The source File remains immutable. Session objects use page numbers and percentages in the visible cropped/rotated page coordinate system. Canvas manipulation and numeric controls update the same objects. Drag previews commit one undo step per gesture; Escape cancels. Keyboard arrows move objects, Delete removes, and numeric width/height provide resizing alternatives. Undo and redo retain at most 20 snapshots; a new edit clears redo. Binary image buffers are shared rather than copied into each snapshot.

Render only the active page at a bounded resolution. Cancel obsolete rendering and invalidate stale exports on edits, undo, redo and file changes. Keep the existing 50-object, input, output and deadline limits until measured performance supports raising them. Do not advertise true text replacement, secure redaction, full Unicode or full Sejda parity before implemented and validated.

## Acceptance gates

- Unit tests cover clamped move/resize geometry and invalid inputs.
- Browser tests exercise mouse and keyboard editing, undo/redo, duplicate/delete, page changes, mobile themes and download invalidation.
- Independently reopen exports and verify text, page geometry and preservation of original content.
- Existing editor/link/comment/markup tests remain green.
- Build, unit tests, full browser suite and dependency audit pass on the exact PR head before merge.
