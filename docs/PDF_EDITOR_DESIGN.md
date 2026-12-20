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
| Text | Formatted single-line overlays and verified replacement of supported source text, including document-wide find/replace | Multiline and Unicode overlays, alignment, embedded/custom font editing and matches spanning text runs |
| Images | Add and position PNG/JPEG overlays. Remove or replace supported page images in their original placement. | Inline images, images inside nested PDF objects, and stamps |
| Markup | Rectangle and ellipse with optional fill, highlights, strike-through, underlines, lines, arrows and freehand drawing. Highlight, underline and strike through selected text with PDF annotations. | Text at arbitrary angles |
| Whiteout | Opaque white cover over page content, with the original content retained in the PDF | Permanent redaction requires its own workflow |
| Links | Add web/page links; separate existing-link editor | Unified link selection; email/phone actions, repeat placement |
| Comments | Add notes; separate standalone-note editor | Unified comment sidebar; replies, popups, rich text |
| Forms | Create and fill text, multiline text, checkbox, dropdown and radio fields in the editor. Select existing widgets on the page or from the field list. | Edit pre-existing field definitions, tab order and signature boxes in the editor |
| Signatures | Shared type/draw/upload, selectable placement and multiple visual signatures in the editor | Additional signature styles, optional camera capture |
| Page operations | Separate organize, crop, rotate, merge tools | Shared document transaction model and history |
| Document creation | File input | Blank document, insert pages, attachments |
| Integrations | Local files only | Explicitly optional cloud import/export, public form sharing; requires a separate privacy/auth design |
| Recovery | Session memory only | Optional user-controlled recovery must not silently persist private documents |

## Stages

1. Visual canvas and editing history on the existing verified export engine. Retain all existing controls and regression tests.
2. Rich overlay tools and unified forms/signatures/links/comments. Each integration must share one document state rather than repeatedly flattening exports.
3. Extend existing-content editing and find/replace beyond the initial supported source text. Evaluate engines against embedded/subset fonts, ligatures, rotated text, RTL, images, clipping, transparency and licensing.
4. Advanced form creation, attachments, stamps and explicitly authorized optional integrations. OCR remains a separately scoped scan workflow.

## Existing-text editing

Existing-text selection and Find & Replace share the same content-stream editor. PaperKit selects independently positioned, single-line text with supported standard PDF fonts and WinAnsi encoding. Replacements retain the original font and position and must fit within the original width. Search matches literal text within supported runs, optionally matches case and searches all supported pages. Replace All is verified as one change before entering undo history. Verification reopens the rewritten document with PDF.js and compares text and baseline positions for every text item on affected pages.

The initial implementation skips scans, custom and embedded fonts, rotated text runs, and strings that span multiple PDF text operands. The scan for editable content is bounded to 4,000 text runs and 64 MiB of decoded page streams, with up to 200 changed runs per document. Extraction is also bounded by text-item counts per page and document. Editing the visible text is suitable for document revisions. Use a dedicated redaction operation to remove sensitive data.

## Existing images

Image editing targets individual image draws in a page’s content stream. Replacements preserve the original transform and surrounding clipping. PaperKit rewrites only the affected page’s streams and resources, reopens the result, and checks the image sequence, pixel dimensions and transforms. Other placements of the same image remain intact. Use a dedicated redaction tool for sensitive content, because editing a draw does not remove every stored copy of its underlying bytes.

## Fillable form fields

New fields use the canvas, placement controls and shared undo history. The export keeps them as interactive AcroForm widgets and verifies their type, names, selected values and page placement after reopening the file. Field names are flat and unique. Radio groups place one button and a visible label per choice. Users can fill the resulting PDF in the editor, in a compatible viewer or with PaperKit’s separate Fill PDF Form tool. In the editor, only changed existing fields receive new appearances, and each applied value participates in the common undo history.

## Architecture and safeguards

The source File remains immutable. Session objects use page numbers and percentages in the visible cropped/rotated page coordinate system. Canvas manipulation and numeric controls update the same objects. Drag previews commit one undo step per gesture; Escape cancels. Keyboard arrows move objects, Delete removes, and numeric width/height provide resizing alternatives. Undo and redo retain at most 20 snapshots; a new edit clears redo. Binary image buffers are shared rather than copied into each snapshot.

Render only the active page at a bounded resolution. Cancel obsolete rendering and invalidate stale exports on edits, undo, redo and file changes. Keep the existing 50-object, input, output and deadline limits until measured performance supports raising them. Describe the supported source text accurately and expand coverage only when the exported content can be validated.

## Acceptance gates

- Unit tests cover clamped move/resize geometry and invalid inputs.
- Browser tests exercise mouse and keyboard editing, undo/redo, duplicate/delete, page changes, mobile themes and download invalidation.
- Independently reopen exports and verify text, page geometry and preservation of original content.
- Existing editor/link/comment/markup tests remain green.
- Build, unit tests, full browser suite and dependency audit pass on the exact PR head before merge.
