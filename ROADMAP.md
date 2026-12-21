# Roadmap

Priorities are provisional and may be reshuffled after validating libraries and deployment costs. Checkmarks reflect features currently implemented on `main`; partial or unverified acceptance criteria remain unchecked.

## Milestone 0 — Product and architecture
- [x] Lock product requirements: no login, no persistent file storage, upload/process/download
- [x] Decide processing model for the current tools: local browser processing
- [x] Create React/TypeScript app shell and minimalist blue/white design system
- [x] Searchable tool catalogue with categories, grouped cards and accessible filter controls
- [x] Establish unit tests, CI and dependency security audit
- [ ] Add linting, formatting and explicit dependency-license checks
- [x] Define client-side file-count, per-file/aggregate size, page-count, output-size and processing-time limits
- [ ] Verify complete cleanup policy with component-level lifecycle tests
- [x] Check PDF, PNG and JPEG file signatures before processing

## Privacy transparency
- [x] Show local processing and resource limits before upload for every tool
- [x] Explain session cleanup, saved downloads, hosting requests and memory limitations
- [x] Link the privacy notice to current security and retention details

## Interface quality
- [x] Remove decorative hero shapes and simplify spacing and typography
- [x] Shared semantic colours and automatic system light/dark themes
- [x] Keyboard skip link, mobile navigation state and Escape dismissal
- [x] Tool selection focuses the workspace; Change tool returns to the catalogue
- [x] Larger helper text and touch targets, responsive catalogue and controls
- [x] Use system fonts to eliminate external font requests
- [ ] Full assistive-technology audit across every document editing workflow
- [ ] Profile large-document performance on lower-memory mobile devices

## Milestone 1 — First usable release (P0)
- [x] Upload via drag/drop and file picker with basic type/size validation
- [x] Local browser processing and downloadable output for implemented tools
- [x] Revoke generated output URLs on replacement, clear and component teardown
- [x] Revoke partially generated split outputs when processing fails
- [ ] Add component-level lifecycle tests for success, failure, cancellation and teardown
- [x] Unit-test URL revocation helper for duplicate URLs and empty cleanup
- [x] Full-document PDF preview and selectable thumbnails (12 at a time, up to 500 pages)
- [x] Merge multiple PDFs
- [x] Merge PDFs, PNGs and JPEGs in upload order with up/down and removal controls
- [x] Visually reorder pages, rotate all or selected pages, delete and extract selected pages
- [x] Split a PDF into one downloadable PDF per page
- [x] Split using custom, non-overlapping page ranges and package multiple outputs as a ZIP (up to 100 outputs and 250 MB per archive)
- [ ] Complete accessibility and error UX review
- [x] Document local-processing limits, cooperative cancellation and timeout behavior
- [ ] Browser end-to-end coverage for invalid files and all tool workflows

## Milestone 2 — Common PDF tools (P1)
- [x] Crop all or selected pages with a local preview
- [x] Resize all or selected pages to standard or custom dimensions
- [x] Add text watermarks, page numbers, headers and footers with page selection
- [x] Compress PDF with structural (preserve quality) and raster (balanced/small) presets, with explicit flattening warnings, before/after sizes and no-growth fallback
- [x] Fill existing text, checkbox and radio fields
- [x] Add signatures with type, draw or upload and page placement
- [x] Protect PDF / unlock with supplied password and authorization
- [x] Images-to-PDF
- [x] PDF-to-images (PNG/JPEG, page selection, DPI, ZIP downloads)
- [x] PDF-to-text for documents with a text layer
- [x] Edit basic document properties (title, author, subject and keywords)
- [x] Create, edit and reorder nested bookmarks with verified page destinations

## Integrated PDF editor
- [x] Document feature comparison, workspace design and staged delivery in [editor design](docs/PDF_EDITOR_DESIGN.md)
- [x] Visual session-object selection, drag/resize, page navigation, duplicate/delete and undo/redo
- [x] Standard font families, bold/italic, explicit size and text color for added text
- [ ] Multiline and rich text overlays and Unicode fonts
- [x] Opaque whiteout, freehand drawing, underline, directional lines and arrows, and filled shapes
- [x] Highlight, underline and strike through selected PDF text as editable PDF annotations
- [x] Fill supported existing AcroForm fields in the editor with shared undo/redo and verified, fillable export
- [x] Type, draw, upload, place and repeat visual signatures in the editor with shared undo/redo
- [ ] Unify existing links and comments in the editor, including email/phone links and repeat placement
- [x] Edit supported existing text and find/replace it across pages, with shared undo/redo and independently verified selectable output
- [ ] Expand existing-text support to embedded and subset fonts, original-text formatting, wider replacements, complex layouts, links in search and matches spanning text runs
- [x] Remove or replace supported images already drawn on a page, with shared undo/redo and verified export
- [ ] Edit images inside nested PDF objects, support inline images and add stamps
- [x] Create text, multiline text, checkbox, dropdown and radio fields with initial values, required flags and verified fillable export
- [ ] Edit pre-existing field definitions, add signature boxes and configure tab order
- [ ] Add blank documents and page insertion, attachment management, and opt-in cloud import/export and fill-and-sign sharing

## Milestone 3 — Editing, scans and advanced organization (P2)
- [x] Add text/image overlays with position/size controls, undo and exported preview
- [x] Add rectangle/ellipse outlines, highlights and strike-through with color, opacity and line controls
- [x] Add HTTP/HTTPS and internal-page links with placement controls, undo and export
- [x] Add Unicode sticky-note comments with optional author, positioning, removal and undo
- [x] Edit/remove existing HTTP/HTTPS and explicit internal-page link destinations with undo
- [x] Import/edit/remove standalone sticky-note comments with Unicode, author controls and undo
- [ ] Reply/popup/rich-text comment editing and named/other link actions
- [ ] Flatten forms/annotations; remove annotations
- [x] Alternate/mix two PDFs with reverse-second scan order and unequal-length handling
- [ ] Split by bookmarks
- [ ] OCR and deskew with language-pack strategy
- [ ] Grayscale, flip, N-up, Bates numbering, split-in-half
- [ ] Repair and split-by-text best-effort workflows

## Milestone 4 — Conversion breadth (P3)
- [ ] Evaluate Word/Excel/PowerPoint conversion engines, fidelity and licensing
- [ ] HTML-to-PDF with sandbox and SSRF controls
- [ ] Batch workflows and general-purpose ZIP downloads (split-tool ZIP downloads implemented)
- [ ] Optional desktop/offline mode
- [ ] Internationalization and additional OCR languages

## Release gates
- Uploaded content and generated outputs are never persisted beyond the page/job lifecycle.
- Tests cover cleanup after success, malformed files, processor errors, cancellation, timeout, and restarts where applicable.
- Resource caps prevent memory and CPU exhaustion.
- Errors are human-readable and do not expose document contents.
- Supported operations and limitations are documented, and licenses of included engines are reviewed.
