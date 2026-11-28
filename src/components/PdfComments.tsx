import { useEffect, useRef, useState } from 'react';
import { readExistingComments, updateExistingComments, type ExistingComment, type CommentChange } from '../utils/existingPdfComments';
import { validateFileSignatures } from '../utils/fileValidation';
import { RESOURCE_LIMITS } from '../utils/resourceLimits';

export default function PdfComments({ file }: { file: File }) {
  const [comments, setComments] = useState<ExistingComment[]>([]);
  const [changes, setChanges] = useState<Record<string, CommentChange>>({});
  const [history, setHistory] = useState<Record<string, CommentChange>[]>([]);
  const [pageCount, setPageCount] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [output, setOutput] = useState('');
  const generation = useRef(0);
  useEffect(() => () => { if (output) URL.revokeObjectURL(output); }, [output]);
  useEffect(() => {
    const id = ++generation.current;
    setComments([]); setChanges({}); setHistory([]); setOutput(''); setError(''); setBusy(true); setPageCount(0); setSkipped(0);
    const deadline = Date.now() + RESOURCE_LIMITS.processingTimeoutMs;
    const active = () => { if (id !== generation.current || Date.now() > deadline) throw new Error('Reading cancelled or timed out.'); };
    void (async () => {
      try {
        if (file.size > RESOURCE_LIMITS.maxFileBytes || !/\.pdf$/i.test(file.name) || await validateFileSignatures([file])) throw new Error('Choose a genuine PDF no larger than 50 MB.');
        const result = await readExistingComments(new Uint8Array(await file.arrayBuffer()), active); active();
        setComments(result.comments); setPageCount(result.pageCount); setSkipped(result.skipped);
      } catch (e) { if (id === generation.current) setError(e instanceof Error ? e.message : 'Cannot read this PDF. Choose an unencrypted PDF.'); }
      finally { if (id === generation.current) setBusy(false); }
    })();
    return () => { generation.current++; };
  }, [file]);
  function invalidate() { generation.current++; setOutput(''); setError(''); setBusy(false); }
  function change(comment: ExistingComment, value: CommentChange) {
    invalidate(); setHistory(old => [...old, changes].slice(-20));
    const next = { ...changes };
    if (!value.remove && (value.text ?? comment.text) === comment.text && (value.author ?? comment.author) === comment.author) delete next[comment.id];
    else next[comment.id] = value;
    setChanges(next);
  }
  async function save() {
    invalidate(); const id = generation.current; setBusy(true);
    const deadline = Date.now() + RESOURCE_LIMITS.processingTimeoutMs;
    const active = () => { if (id !== generation.current || Date.now() > deadline) throw new Error('Processing cancelled or timed out.'); };
    try {
      const bytes = await updateExistingComments(new Uint8Array(await file.arrayBuffer()), Object.values(changes), active); active();
      setOutput(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })));
    } catch (e) { if (id === generation.current) setError(e instanceof Error ? e.message : 'Could not update comments.'); }
    finally { if (id === generation.current) setBusy(false); }
  }
  return <section aria-label="Existing PDF comments">
    <p>Edit text and authors or remove existing standalone sticky-note comments. Note positions, icons and page content stay unchanged. Digital signatures will be invalidated.</p>
    <p className="inline-help">Up to 200 supported notes are listed in page order. Locked notes, replies, popup relationships, rich text and custom appearances are preserved but cannot be edited here. Open the downloaded PDF in a viewer to review comments. To add new notes, use Add text &amp; images.</p>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Working…</p>}
    {!busy && pageCount > 0 && <p role="status">{comments.length} editable comments found. {skipped} unsupported or excess comments preserved.</p>}
    {comments.map((comment, index) => <fieldset className="editor-item" key={comment.id} disabled={busy}>
      <legend>Comment {index + 1} — page {comment.page}</legend>
      {changes[comment.id]?.remove ? <p>Marked for removal</p> : <>
        <label>Comment text<textarea aria-label={`Comment ${index + 1} text`} rows={4} maxLength={2000} value={changes[comment.id]?.text ?? comment.text} onChange={e => change(comment, { ...changes[comment.id], id: comment.id, text: e.target.value })}/></label>
        <label>Author (optional)<input aria-label={`Comment ${index + 1} author`} maxLength={100} value={changes[comment.id]?.author ?? comment.author} onChange={e => change(comment, { ...changes[comment.id], id: comment.id, author: e.target.value })}/></label>
      </>}
      <button type="button" disabled={Boolean(changes[comment.id]?.remove)} onClick={() => change(comment, { id: comment.id, remove: true })}>Remove comment {index + 1}</button>
    </fieldset>)}
    <div className="option-row"><button type="button" disabled={busy || !history.length} onClick={() => { invalidate(); setChanges(history[history.length - 1]); setHistory(history.slice(0, -1)); }}>Undo comment change</button>
    <button type="button" className="primary-button" disabled={busy || !Object.keys(changes).length} onClick={save}>Save comment changes</button></div>
    {busy && <button type="button" onClick={invalidate}>Cancel comment processing</button>}
    {output && <><p role="status">Comment changes verified. Review them in a PDF viewer.</p><a className="primary-button" href={output} download="paperkit-comments.pdf">Download updated comments PDF</a></>}
    <p className="inline-help">Files stay on this device. Undo keeps 20 changes. Editing revokes the previous download; Clear all or switching tools discards the session.</p>
  </section>;
}
