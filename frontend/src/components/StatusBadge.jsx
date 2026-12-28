const LABELS = { connecting: 'Connecting', live: 'Live', offline: 'Offline, retrying' };

export default function StatusBadge({ connection }) {
  return (
    <span className={`status status-${connection}`} role="status">
      <span aria-hidden="true">{connection === 'live' ? '●' : '○'}</span> {LABELS[connection]}
    </span>
  );
}
