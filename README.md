# PaperKit

> **⚠️ LEGAL NOTICE — LAWFUL USE ONLY**
>
> **Use PaperKit only for lawful and authorized purposes. Do not use this project to commit, facilitate, or conceal any illegal activity, or to infringe another person's rights. You are solely responsible for how you use this software and for ensuring that your use complies with all applicable laws. To the maximum extent permitted by law, the repository owner and contributors disclaim responsibility and liability for misuse of this project or for consequences arising from its use. This notice does not limit any rights or obligations that cannot legally be excluded.**
>
A minimalist, open-source PDF workspace inspired by the breadth of modern online PDF utilities.

## Product principles
- No login, accounts, user profiles, or authentication wall.
- Minimalist, accessible interface with LinkedIn-inspired blue and white accents, without LinkedIn branding.
- Upload → process → download.
- No persistent document storage. The initial tools process entirely in your browser using PDF-Lib; files and generated outputs remain in page memory.
- Clear files and revoke output object URLs when the user clears the session.

## Current prototype
- Merge PDFs, PNGs and JPG/JPEGs in one document, with reorder/remove controls before processing
- Rotate all pages in a PDF
- Extract and delete page ranges (example: `1-3, 5`)
- Reorder pages in a PDF
- Split every page into individual PDFs, or split custom ranges such as `1-3, 5, 8-10` into separate PDFs
- Download split results individually or as a single local ZIP archive (STORE/no compression, no extra dependency)
- Convert PNG/JPEG images to PDF
- Export PDF pages as PNG/JPEG at 72, 150, 200, or 300 DPI; select page ranges and download individually or as ZIP
- Compress PDFs with three presets (preserve quality, balanced or small file) and show exact before/after size and percentage saved; keep the original if no improvement is found
- Local PDF preview (up to the first 6 pages)
- Drag-and-drop upload, file picker, file removal, output download and responsive layout
- Extension/MIME validation plus PDF, PNG and JPEG file-signature checks
- Configurable client-side resource caps: 20 files, 50 MB per file, 200 MB total input, 500 pages per PDF (500 pages total for merge), and 250 MB generated output. Splitting is limited to 100 outputs per job, and the ZIP file must also fit within 250 MB.
- Cooperative cancellation at processing checkpoints and a 2-minute processing deadline; cancellation cannot interrupt a PDF library call already in progress
- Unit tests, dependency security audit and browser smoke tests in CI

This is an initial functional slice, not full Sejda feature parity. Some limitations remain, including deeper structural PDF validation, selected-page rotation, TIFF export and full end-to-end coverage. See [FEATURES.md](FEATURES.md) and [ROADMAP.md](ROADMAP.md).

## Merge PDF usage
Choose **Merge PDF** and add PDF, PNG or JPG/JPEG files in any combination. Files are merged **top to bottom**; use the up/down arrows to change their order or remove a file before processing. Each PDF contributes all its pages, and every supported image adds one page. Images retain their original pixel dimensions as PDF points (no automatic A4 resizing). The combined document is limited to **500 pages**. For safety, each image is limited to **40 megapixels** and **14,400 pixels per side**. Files are signature-checked before processing; unreadable images and PDFs show actionable errors. All processing stays local to your browser.

## Split PDF usage
Choose **Split PDF** and pick **Every page** or **Custom page ranges**. In custom mode, each comma-separated item becomes its own PDF: `1-3, 5, 8-10` produces three PDFs containing pages 1–3, 5, and 8–10. Overlapping, reversed and out-of-range segments are rejected. Download an individual PDF or all outputs as a ZIP. The ZIP is created locally in your browser and retains PDF bytes without additional compression.

## PDF to Images usage
Choose **PDF to Images**, upload **one PDF**, select **PNG** (lossless) or **JPEG** (quality 90%), and set the resolution to **72, 150, 200, or 300 DPI**. Export all pages or specify page numbers/ranges such as `1-3, 5`. A single selected page downloads directly; multiple pages can be downloaded individually or together as a local ZIP archive. Outputs are ordered by page number; repeated page references are deduplicated.

Limits: up to **100 exported pages**, a **250 MB** combined image/ZIP output cap, **16 megapixels** and **8192 pixels per side** per rendered page. Use lower DPI or a smaller page range if a limit is reached. Password-protected PDFs are not currently supported. TIFF export and configurable JPEG quality are future enhancements. Rendering happens locally using PDF.js and browser canvas; no file uploads or document persistence. Generated object URLs are revoked on output replacement, clear, and teardown. PDF.js renders may be canceled between or during page operations.

## Resize PDF usage

Choose A4, A3, Letter, Legal, or enter a custom width and height in millimetres (1–5080 per side). Leave the range blank for all pages. PaperKit fits the visible area proportionally, centers it on the sheet, and previews the first selected page from the finished PDF. Existing crops stay clipped and text stays selectable. Selected pages with annotations, links, or form widgets cannot be resized. Custom print boxes on resized pages reset to the new sheet. Processing stays on this device.

## Crop PDF usage

Set the four margins as percentages of the visible page, using the sliders or number fields. Leave the page range blank for all pages. The preview outlines the retained area on the first selected page. The downloaded PDF preserves page order, rotation and underlying content. Cropped content can be recovered, so use a dedicated redaction tool for sensitive information.

## PDF to Text usage

Choose one PDF and leave the range blank for all pages, or enter a range such as `2-3, 5`. Download a UTF-8 text file with form-feed separators between selected pages. Reading order depends on the embedded text layer. Blank or scanned pages retain their position, and an entirely textless selection explains that scans need OCR. Password-protected PDFs are unsupported. Processing and downloads stay local.

## Compress PDF usage

Choose **Compress PDF**, upload one PDF, and select a preset:

- **Preserve quality (structural rewrite):** use PDF-Lib object stream serialization to attempt reducing PDF structure without deliberately rasterizing content. **A reduction is not guaranteed.** This processing is not a bit-for-bit identity transformation; existing digital signatures may become invalid if the document is rewritten.
- **Balanced:** render pages locally to JPEG at **144 DPI**, **76%** quality and reassemble as a PDF.
- **Small file:** render pages locally to JPEG at **96 DPI**, **55%** quality and reassemble as a PDF.

**Important:** Balanced and Small file **flatten the pages** when they yield a smaller PDF. Searchable/selectable text, annotations, forms, links, accessibility tags, editable PDF objects and existing digital signatures are not retained. Image detail may visibly degrade. Preserve quality is safer for editable documents, although rewriting may still affect specialized PDF features or digital signatures. Password-protected PDFs are not supported.

The workspace shows the **original file size, actual output size and percentage saved**. If a preset produces an equal or larger file, PaperKit **retains the original bytes**, reports **0% saved**, and explains that the document could not be reduced with that preset. It never claims savings where none occurred.

All processing runs locally using existing PDF-Lib/PDF.js and browser canvas, without sending documents to a server or introducing extra dependencies. Limits: **50 MB** source file, **250 MB** candidate output, **up to 500 pages** for structural rewriting or **100 pages** for raster compression, **16 megapixels / 8192 pixels per side** for rasterization, and the existing **2-minute cooperative processing deadline**. Render work can be cancelled during page processing, but an active PDF-Lib operation cannot be forcibly stopped. Temporary canvases and output links are released after use/reset/teardown; full lifecycle verification is tracked separately.

## Development
Requires Node.js 20+.

```bash
npm install
npm run dev
npm test
npm run build
```

## Privacy model
The prototype does not send selected files to a PaperKit server or persist them. Local processing still consumes browser memory and runs in the current page. To reduce accidental browser exhaustion, the prototype limits sessions to 20 files and 200 MB total input (50 MB per file), caps PDF operations at 500 pages per PDF (and 500 pages total for merge), caps generated output at 250 MB, and applies a 2-minute processing deadline. Cancellation is cooperative between processing steps; an active PDF-Lib operation cannot be forcibly interrupted. Users can clear the session to release generated PDF and ZIP object URLs. These links are also revoked when an output is replaced or the page is closed. More complex future operations should preserve local processing where practical; clearly disclose any unavoidable temporary server-side processing. Never use a database or object store for document retention. Avoid logging filenames, file contents, extracted text, or passwords.

## Proposed stack
- TypeScript + React + Vite
- PDF-Lib for initial page operations
- PDF.js for future page previews
- Vitest + browser automation for tests
- Self-hostable deployment

## Licensing
Original PaperKit code is provided under the MIT License. Review each dependency's license and any external processing engine before bundling or distribution.

## Fill PDF Form usage

Choose one standard PDF containing existing form fields. Edit text, checkbox, dropdown and radio values, then save an editable PDF or choose to flatten all form fields. Read-only and unsupported fields retain their values. Text entry supports Helvetica's Western European character set. XFA and encrypted PDFs are unsupported. Limits are 200 fields, 500 pages and the existing upload/output caps. Form values stay in page memory until Clear all or switching tools. Signature placement is planned.

## Sign PDF usage

Choose one PDF and type, draw, or upload a PNG/JPEG signature. Select a page and adjust position and size using the percentage controls. The preview and output follow the page's displayed rotation and crop. The signature is embedded as an image, while existing form fields remain editable. This provides a visual signature without digital certificate verification. Uploads are limited to 2 MB and 4 megapixels. Signature data stays in page memory and is discarded on Clear all or switching tools.

## Draw and mark up PDF pages

In **Add text & images**, choose **Draw freehand** and drag on the page with a mouse, pen, or touch. Each stroke is one undo step. Select it to move, resize, recolor, or delete it. Use **Add line** or **Add arrow** for directional straight marks, **Add underline** to mark the bottom of a box, and **Fill shape** to set a rectangle or ellipse’s interior color.

Use **Mark up selected text**, select a visible passage, and choose **Highlight selection**, **Underline selection**, or **Strike through selection**. PaperKit exports each mark as an editable PDF annotation. Text selections can span lines on the same page and support right-angle text orientations. Scanned pages need a text layer.

**Add whiteout** places an opaque white rectangle on the page. Covered content remains in the PDF and can still be recovered. Use a dedicated redaction tool for sensitive information.

## Edit existing PDF images

Open **Add text & images** and choose **Edit existing images**. Select an outlined image or use the page’s image list. Remove it or replace it with a PNG or JPEG up to 2 MB and 4 megapixels. A replacement uses the same position and transform and may stretch to fit. Undo and redo are shared with text and overlay edits. PaperKit verifies image placement in the exported file.

The editor supports up to 20 changes to images drawn directly on a PDF page. Images inside nested objects, image masks, and pages containing inline images are outside the supported editing subset. Use a dedicated redaction tool to remove sensitive information.

## Create fillable PDF fields

Open **Add text & images**, choose a form field type, and click **Add form field**. Name the field and drag or resize it in the canvas. Use the numeric controls for exact page placement. Text and multiline text fields accept an initial value. Radio groups and dropdowns take one choice per line and can start with a selection. The required flag is saved in the PDF. Turn on **Initially checked** to set a checkbox’s starting state.

The exported PDF keeps its fields fillable, and the editor verifies them after reopening the export. Open the result in a compatible PDF viewer or use **Fill PDF Form**. Form authoring supports standard AcroForms. Field values and choices use characters supported by Helvetica.

## Watermark and page labels

Choose a watermark, page number, header or footer. Enter one line of text and optionally use {page}, {pages}, {number}, or {date}. Source page numbers follow the PDF, sequential numbers follow selected pages starting at your chosen value, and dates use UTC. Leave the range empty for all pages. Configure font size, opacity, angle and position. Labels remain selectable text, use Helvetica's Western European character set, and must fit within each visible page. The result preview shows the first selected page after processing. Files stay local.

## Edit PDF properties

Load one PDF to view and edit its title, author, subject and keywords. Unicode values up to 2,000 characters are supported. Empty values clear a property. Saved properties are reread from the output before offering a download. PDFs containing a separate XMP metadata stream are displayed without editing, to avoid conflicting metadata. This edits document properties only and does not remove hidden document content. Clear all or switch tools to discard entered values.

## Create PDF bookmarks

Choose one PDF to load its existing internal page bookmarks, or start a new outline. Edit titles and destination pages; Up/Down moves entire branches among siblings, Indent nests a branch under the preceding sibling, and Outdent moves it after its parent. Remove branch also removes all its children. Supports 500 entries, 10 levels, and Unicode titles up to 200 characters. Internal named destinations are resolved to page numbers. Unsupported actions (such as web links), missing destinations, and oversized outlines disable editing instead of silently dropping entries.

Saving rewrites destinations to fit-page view and expands the outline; existing zoom settings, styling, and collapsed states are not retained. Confirm this change before saving an existing outline. PDF.js independently verifies saved titles, hierarchy and destination pages before download. Processing stays local; Clear all or switching tools discards entries and releases downloads.

## Visual page organizer

Browse every page of a PDF (up to 500 pages) in batches of 12 thumbnails, jump to a page, and open a larger local preview. Thumbnail canvases have a maximum edge of 180 pixels; large previews are capped at 900 pixels. Only the current batch and optional large view are rendered. Preview tasks and canvases are released when navigating, replacing or clearing a document.

Use page checkboxes or Select all/Clear selection with Rotate, Delete and Extract. The page-range field stays in sync with thumbnail selection. Rotation defaults to all pages; selecting thumbnails switches it to selected pages. Reorder supports drag/drop within the visible batch and Earlier/Later keyboard buttons across batches. Displayed positions show the export order. Invalid selections and attempts to delete every page are rejected.

## Protect and unlock PDF

Protect one unencrypted PDF with AES-256, or unlock an encrypted PDF with a valid user or owner password. Processing stays in a disposable browser worker; documents and passwords are never uploaded or saved. Password fields clear when processing begins. Keep the password safe: recovery is unavailable.

Supports one PDF up to 50 MB and 500 pages, with a 120-second timeout and cancellation. New passwords need at least 8 characters and at most 127 UTF-8 bytes. Output encryption and page count are verified before download. Rewriting invalidates existing digital signatures. See [engine decisions and limitations](docs/pdf-security.md) and [third-party notices](public/licenses/README.md). This software is based in part on the work of the Independent JPEG Group.

## Text and image editor

Choose **Add signature** to type a name in a signature style, draw a signature, or upload a PNG or JPEG. Click **Place signature on page** and choose a position on the page. Use the keyboard or numeric controls for placement, movement and resizing. Place the same signature on other pages or create additional signatures. Signatures share the editor's undo, redo, duplicate and remove controls and export alongside form values and other edits. The saved visual signatures are embedded as images, with form fields remaining fillable.

Choose **Fill existing form fields** to fill text, multiline text, checkboxes, dropdowns and radio groups already in a standard AcroForm. Select an outlined widget on the current page or choose a field from the document list, then apply its value. Filling shares undo and redo with other edits. The editor verifies the exported field values and appearances, and the downloaded fields remain interactive. Read-only and unsupported fields are preserved. Form text uses characters supported by Helvetica.

Add up to 50 text or PNG/JPEG overlays across a PDF. Set each overlay’s page, left/top position and width/height using keyboard-accessible percentage fields; remove overlays or undo the last 20 changes. Later overlays appear above earlier ones. Text is a single line of up to 200 Western European characters in Helvetica, automatically fitted to its box between 6 and 144 pt. Images retain their proportions within the chosen box, anchored at its lower-left, and are limited to 2 MB and 4 megapixels each.

Preview edited PDF renders the actual exported file; edits revoke the prior download and discard that preview. Processing stays local. Clear all or switching tools releases the editing state and undo history. Supports unencrypted PDFs up to 50 MB and 500 pages. Editing invalidates digital signatures. Use a dedicated redaction tool to remove sensitive data. Standalone existing comments can be edited with Edit PDF comments, and existing link destinations with Edit PDF links.

Choose **Edit existing text**, then select an outlined run or choose one from the page list. Enter replacement text and apply it, or use **Find & Replace** to search supported text across the document. Replacements keep the original font and fit within the original width. The editor verifies selectable output and surrounding text positions before it records the change. Replace All can be undone as one step. This first release supports independently positioned WinAnsi text in standard PDF fonts. Scans, embedded/custom fonts, rotated runs, and matches spanning multiple text runs are outside its supported editing subset.

### Shapes and visual markup

The text/image editor also adds rectangle and ellipse outlines, translucent highlights, and strike-through. Set the page and percentage box, color, opacity (0.05–1), and line thickness (0.5–12 pt). Highlights use multiply blending to preserve underlying dark text; strike-through crosses the center of its box. Outlines and strokes stay inside the box, including on rotated or cropped pages. All markups share the 50-object limit, undo, removal, preview and download cleanup.

Markups are permanent page graphics, not editable PDF comments or automatic text-range annotations. Underlying text remains selectable; covering or striking through it does not redact it. Preview the exported result before downloading.

### Web and page links

Use Add web link or Add page link in the text/image editor to place a clickable rectangle over a PDF page. Set its page, percentage position and size, then enter an HTTP/HTTPS URL or a destination page. URLs with credentials, spaces, control characters or more than 2048 encoded characters are rejected. No URL is fetched during processing. Internal links open their destination page in fit-page view.

Each new link includes a thin blue frame in the exported PDF so its area is visible in the canvas preview. Follow links in a PDF viewer after downloading; the PaperKit canvas preview is not interactive. You can change destinations, move, resize, remove and undo links added during the current session. Original link annotations and other annotations are preserved. Use Edit PDF links to change or remove supported existing destinations. Links share the 50-object cap and download cleanup of other editor objects.

### Sticky-note comments

Use Add comment in the text/image editor to add a real PDF sticky-note annotation. Enter multiline Unicode text (1–2000 characters), an optional author (up to 100 characters), a page and percentage coordinates. Each yellow note icon occupies 22 pt and must fit inside the visible page. Edit, remove and undo notes added during the session; notes share the 50-object and 20-change undo limits.

Comments remain editable in supporting PDF viewers and do not change page text. The canvas preview does not show note icons or popups: open the downloaded PDF in a viewer with comment support to review them. Existing comments are preserved. Use Edit PDF comments to import and change supported standalone notes. No author is inferred or stored automatically. Processing and download cleanup stay local.

### Edit existing PDF links

Choose **Edit PDF links** and upload one unencrypted PDF (up to 50 MB / 500 pages). Change an HTTP/HTTPS URL or an explicit internal page destination, or remove a link. Undo retains the last 20 changes. Up to 200 supported links are listed in source page order, with a 10,000-annotation inspection cap. Named destinations, locked links, non-web URLs, chained actions and other unsupported links are left intact and counted; this is not a PDF sanitization tool.

Link rectangles, borders and page artwork remain unchanged. Removing a link removes its clickable annotation, not its underlying text or any frame drawn into page content. Changing an internal destination resets its zoom to fit-page view; untouched destinations retain their original settings. Shared annotation objects are copied before edits to avoid changing other occurrences. No destination is fetched. Saved destinations are verified before download. Open the result in a PDF viewer to test links; editing invalidates the previous download, and clearing files or switching tools discards state. Rewriting invalidates digital signatures.

### Edit existing PDF comments

Choose **Edit PDF comments** and upload one unencrypted PDF (up to 50 MB / 500 pages). Import up to 200 standalone sticky notes, edit their multiline Unicode text (1–2000 characters) and optional author (up to 100 characters), remove notes, or undo the last 20 changes. Empty source notes can be filled or removed. Note positions, icons, colors and page content are preserved; edited notes receive a new modification timestamp. Shared annotation objects are copied so other occurrences remain unchanged.

Locked notes, reply threads (including their parent notes), popup relationships, rich text, custom appearances and status-bearing notes are preserved and excluded from editing. Unsupported or excess sticky notes are counted; other annotation types are untouched. Inspection is limited to 10,000 annotations. This is not a sanitization or redaction tool. Saved text and authors are verified before download. Open the result in a PDF viewer to review notes. Processing stays local; edits revoke the old download and clearing or switching tools discards state. Rewriting invalidates digital signatures.

### Alternate & mix PDFs

Choose **Alternate & mix PDFs** and upload exactly two unencrypted PDFs. File arrows choose the starting document. Pages alternate A1, B1, A2, B2; any remaining pages from the longer document are appended. Select **Reverse second PDF** for back pages scanned in reverse order: A1, B-last, A2, B-last-minus-1. Download the mixed file after reviewing its first-page preview.

Page dimensions, crops, rotations and selectable text are preserved. PDFs containing annotations, links or form fields are rejected because their relationships cannot safely be copied by this tool. Document-level bookmarks, metadata, accessibility tags and digital signatures are not retained. Limits: 50 MB per input, 500 combined pages, 250 MB output and the existing two-minute cooperative processing deadline. Processing stays local. Changing order/options revokes the old download; clearing the session releases outputs and resets the reverse option.

### Find a tool

Search tool names and descriptions, or filter by Organize pages, Edit & annotate, Convert & compress, and Sign & secure. Search ignores case and extra spaces; multiple words must all match. Escape clears the search and Reset filters restores every tool. Filtering does not change the active tool, uploaded files or existing download. Search stays in memory and is not sent to a server or stored.
