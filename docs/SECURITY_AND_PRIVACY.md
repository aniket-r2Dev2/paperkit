# Security and privacy

## Current browser processing

All current tools run on the user's device. No account is required. Selected documents, filenames, extracted text and passwords are not sent to a PaperKit document-processing service. PaperKit does not persist documents in a database, object store, localStorage, sessionStorage or IndexedDB, and does not add document-content analytics.

The browser downloads the application, PDF engines and other static resources from the website host. Hosting providers may receive ordinary HTTP metadata, including IP addresses. This local document-processing policy does not promise that visiting the website produces no network requests or hosting logs.

## Session retention and cleanup

Files, previews, editing state and generated results are held for the active page session. Clear all removes selected files and results from the workspace and unmounts file-specific editors. Generated download object URLs are revoked when replaced, cleared or their owning component unmounts. Closing the tab ends the page session. Browser memory reclamation is browser-managed; releasing references is not a guarantee of secure memory erasure.

Downloaded files remain in the location chosen by the user. Clearing PaperKit does not delete downloads or original files. Cancel stops processing where supported; it is not the same as clearing selected inputs. Use Clear all to remove inputs from the workspace.

## Resource limits and limitations

- Up to 20 selected files, 50 MB per file and 200 MB combined input.
- Up to 500 pages per PDF; merge and alternate/mix also cap combined pages at 500.
- Generated outputs are limited to 250 MB; individual tools may enforce lower limits shown in their settings.
- Processing uses a 120-second deadline. Most processing checks cancellation and deadlines between steps; an active synchronous PDF operation may finish before cancellation takes effect. Password processing uses a worker that can be terminated.
- These limits do not guarantee a fixed peak memory budget, safe processing of every hostile PDF, or completion on low-memory devices.

Inputs are checked for supported signatures and sizes. Password-based unlock requires a supplied password and authorization. Engine-specific limitations and licensing are documented in [PDF security](pdf-security.md) and the repository's public license notices. Broader hardening and complete component lifecycle coverage remain open roadmap items.

## Requirements for future changes

Do not log file bytes, extracted text, passwords, metadata or filenames. Any future server processing must be disclosed before file selection and must define bounded processing, isolation, cleanup on all exit paths and retention. Never introduce a document database or object store silently. Remote conversion features must address URL fetching, SSRF and server resource isolation before release.
