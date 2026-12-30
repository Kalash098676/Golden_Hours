import { useCallback, useEffect, useState } from 'react';
import { getAudit } from '../api/rest.js';
import { auditDetails, auditText } from '../auditText.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { useSearch } from '../hooks/useSearch.jsx';

const PAGE = 50;
const time = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Who changed what, newest first. */
export default function AuditLog() {
  const [entries, setEntries] = useState(null);
  const [more, setMore] = useState(false);
  const { error, attempt } = useAttempt();
  const [search, matches] = useSearch('Search the loaded entries');

  const load = useCallback((before) => attempt(async () => {
    const page = await getAudit(PAGE, before);
    setEntries((old) => (before ? [...old, ...page] : page));
    setMore(page.length === PAGE);
  }), [attempt]);
  useEffect(() => { load(); }, [load]);

  return (
    <section>
      <p className="muted">Logins and changes by admins, dispatchers and hospitals. Entries are deleted after 180 days. What drivers decide about patients is in the hospital's severity log.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!entries && !error && <p className="muted" role="status">Loading…</p>}
      {entries?.length === 0 && <p>Nothing has been changed yet.</p>}
      {entries?.length > 0 && search}
      {entries?.length > 0 && (
        <ul className="rows activity">
          {entries.filter((entry) => matches(entry.by, auditText(entry))).map((entry) => (
            <li key={entry.id}>
              <time dateTime={entry.at} className="muted">{time(entry.at)}</time>
              <span>{auditText(entry)}{entry.details && <><br /><span className="muted">{auditDetails(entry.details)}</span></>}</span>
              <span><strong>{entry.by}</strong>{entry.role !== entry.by && <span className="muted"> {entry.role}</span>}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="buttons">
        <button type="button" onClick={() => load()}>Refresh</button>
        {more && <button type="button" onClick={() => load(entries.at(-1).id)}>Show older</button>}
      </p>
    </section>
  );
}
