/** The three numbers a dispatcher looks at first. */
export default function LiveNumbers({ ambulances, emergencies, shadow = false }) {
  const waiting = emergencies.filter(({ ambulanceId }) => !ambulanceId).length;
  const critical = emergencies.filter(({ severity }) => severity === 1).length;
  return (
    <section aria-label="Right now">
      <dl className="live-numbers">
        <div className={critical > 0 ? 'alarm' : undefined}><dt>Critical</dt><dd>{critical} <small>of {emergencies.length}</small></dd></div>
        <div className={waiting > 0 ? 'alarm' : undefined}><dt>{shadow ? 'Not recorded' : 'Unassigned'}</dt><dd>{waiting}</dd></div>
        <div><dt>Free now</dt><dd>{ambulances.filter(({ free }) => free).length} <small>of {ambulances.length}</small></dd></div>
      </dl>
    </section>
  );
}
