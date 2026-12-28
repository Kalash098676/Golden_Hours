import { useEffect } from 'react';

const SHOWN_MS = 6000;

function Notice({ notice, onExpire }) {
  useEffect(() => {
    const timer = setTimeout(() => onExpire(notice.id), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [notice.id, onExpire]);
  return <li>{notice.text}</li>;
}

/** Short messages over the map about what just happened. */
export default function Notices({ notices, onExpire }) {
  return (
    <ul className="notices" aria-live="polite">
      {notices.map((notice) => <Notice key={notice.id} notice={notice} onExpire={onExpire} />)}
    </ul>
  );
}
