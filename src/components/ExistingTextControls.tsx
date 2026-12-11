import { useEffect, useState } from 'react';
import {
  maxReplacementLength, maxTextChanges, type ExistingTextChanges, type ExistingTextRun,
} from '../utils/pdfExistingText';

type Props = {
  runs: ExistingTextRun[];
  selected: ExistingTextRun | undefined;
  page: number;
  changes: ExistingTextChanges;
  busy: boolean;
  onSelect: (run: ExistingTextRun) => void;
  onApply: (changes: ExistingTextChanges, message: string) => void;
};

export default function ExistingTextControls({ runs, selected, page, changes, busy, onSelect, onApply }: Props) {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [message, setMessage] = useState('');
  const [found, setFound] = useState<{ id: string; offset: number }>();
  const currentText = selected && (changes[selected.id] ?? selected.text);

  useEffect(() => { setDraft(currentText ?? ''); }, [currentText, selected?.id]);

  const pageRuns = runs.filter(run => run.page === page);
  const literal = query && new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi');
  const matches = literal ? runs.flatMap(run => {
    const value = changes[run.id] ?? run.text;
    const occurrences = [...value.matchAll(literal)];
    return occurrences.length ? [{ run, value, occurrences }] : [];
  }) : [];
  const matchCount = matches.reduce((count, match) => count + match.occurrences.length, 0);
  const selectedMatch = matches.find(match => match.run.id === selected?.id);
  const selectedOccurrence = selectedMatch?.occurrences.find(match =>
    found?.id === selected?.id && match.index === found?.offset) ?? selectedMatch?.occurrences[0];
  const matchNumber = selectedMatch && selectedOccurrence
    ? matches.slice(0, matches.indexOf(selectedMatch)).reduce((count, match) => count + match.occurrences.length, 0)
      + selectedMatch.occurrences.indexOf(selectedOccurrence) + 1
    : 0;

  function commit(updates: { run: ExistingTextRun; value: string }[], message: string) {
    const next = { ...changes };
    for (const { run, value } of updates) {
      if (value === run.text) delete next[run.id];
      else next[run.id] = value;
    }
    if (Object.keys(next).length > maxTextChanges) {
      setMessage(`Change up to ${maxTextChanges} text runs per document.`);
      return;
    }
    if (Object.keys(next).length === Object.keys(changes).length && Object.keys(next).every(id => next[id] === changes[id])) {
      setMessage('The document text is unchanged.');
      return;
    }
    setMessage('');
    onApply(next, message);
  }

  function replace(all: boolean) {
    if (!literal || (!all && (!selectedMatch || !selectedOccurrence))) return;
    if (all && matches.length > maxTextChanges) {
      setMessage(`Replace All can change up to ${maxTextChanges} text runs at a time. Use a more specific search.`);
      return;
    }
    if (all) {
      commit(matches.map(({ run, value }) => ({ run, value: value.replace(literal, () => replacement) })),
        `Replaced ${matchCount} matches across ${matches.length} text runs.`);
    } else if (selectedMatch && selectedOccurrence) {
      const { index, 0: matched } = selectedOccurrence;
      const { run, value } = selectedMatch;
      commit([{ run, value: value.slice(0, index) + replacement + value.slice(index + matched.length) }], 'Replaced one match.');
    }
  }

  function findNext() {
    const current = matches.findIndex(match => match.run.id === found?.id && match.run.id === selected?.id);
    const nextInRun = found && matches[current]?.occurrences.find(match => match.index > found.offset);
    const next = nextInRun ? matches[current] : matches[(current + 1) % matches.length];
    if (next) {
      setFound({ id: next.run.id, offset: (nextInRun || next.occurrences[0]).index });
      onSelect(next.run);
    }
  }

  return <section aria-label="Edit existing PDF text" className="editor-existing-text">
    <p className="inline-help">Select outlined text on the page or use the list below. Search covers the indexed text runs in this document. Replacements must fit the original width and use its font. This first release supports independently positioned text in standard PDF fonts.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (selected && draft && draft !== currentText) commit([{ run: selected, value: draft }], 'Edited existing PDF text.');
    }}>
      <div className="option-row">
        <label>Text on this page<select aria-label="Text on this page" value={selected?.id ?? ''} disabled={busy || !pageRuns.length} onChange={event => {
          const run = pageRuns.find(entry => entry.id === event.target.value);
          if (run) {
            setFound(undefined);
            onSelect(run);
          }
        }}>
          <option value="" disabled>{pageRuns.length ? 'Choose text to edit' : 'No supported text on this page'}</option>
          {pageRuns.map((run, i) => <option key={run.id} value={run.id}>{i + 1}. {changes[run.id] ?? run.text}</option>)}
        </select></label>
        <label>Edit selected text<input id="existing-text-draft" disabled={busy} readOnly={!selected} value={draft} maxLength={maxReplacementLength} onChange={event => setDraft(event.target.value)}/></label>
        <button disabled={busy || !selected || !draft || draft === currentText}>Apply text edit</button>
      </div>
    </form>
    <fieldset disabled={busy}>
      <legend>Find &amp; Replace</legend>
      <div className="option-row">
        <label>Find text<input value={query} maxLength={maxReplacementLength} onChange={event => { setQuery(event.target.value); setMessage(''); setFound(undefined); }}
          onKeyDown={event => { if (event.key === 'Enter' && matches.length) { event.preventDefault(); findNext(); } }}/></label>
        <label>Replace with<input value={replacement} maxLength={maxReplacementLength} onChange={event => setReplacement(event.target.value)}/></label>
        <label><input type="checkbox" checked={matchCase} onChange={event => { setMatchCase(event.target.checked); setFound(undefined); }}/> Match case</label>
      </div>
      <div className="option-row">
        <button type="button" disabled={!matches.length} onClick={findNext}>Find next</button>
        <button type="button" disabled={!selectedMatch} onClick={() => replace(false)}>Replace match</button>
        <button type="button" disabled={!matches.length} onClick={() => replace(true)}>Replace all</button>
      </div>
      {query && matchNumber > 0 && <p aria-live="polite">Match {matchNumber} of {matchCount} on page {selectedMatch?.run.page}.</p>}
      {query && <p aria-live="polite">{matchCount} {matchCount === 1 ? 'match' : 'matches'} in {matches.length} supported text {matches.length === 1 ? 'run' : 'runs'}.</p>}
    </fieldset>
    {message && <p role="status">{message}</p>}
  </section>;
}
