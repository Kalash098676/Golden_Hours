import { useState } from 'react';
import { FLOWS } from './flows.js';

/** One box and the arrow to the next one. A question also shows its other answer. */
function Box({ kind, title, text, on, aside, turn }) {
  return (
    <li className={`chart-box chart-${kind}`} style={{ '--turn': turn }}>
      <div className="chart-shape"><h3>{title}</h3></div>
      {on && <span className="chart-answer">{on}</span>}
      {aside ? (
        <div className="chart-aside"><span className="chart-answer">{aside[0]}</span><p>{aside[1]}</p></div>
      ) : <p>{text}</p>}
    </li>
  );
}

/** @param {string} [only]  shows one kind of user, without the choice */
export default function FlowChart({ only }) {
  const [chosen, setChosen] = useState(only ?? FLOWS[0].key);
  const { key, summary, boxes, link: [href, label] } = FLOWS.find((flow) => flow.key === chosen);
  return (
    <div className="chart-card">
      {!only && <div className="segments" role="group" aria-label="Who are you?">
        {FLOWS.map(({ key: each, name }) => (
          <button key={each} type="button" aria-pressed={each === chosen} onClick={() => setChosen(each)}>{name}</button>
        ))}
      </div>}
      <div aria-live="polite">
        <p className="chart-summary">{summary} <a href={href}>{label}</a></p>
        {/* The key starts the animation again for each user. */}
        <ol className="chart" key={key}>{boxes.map((box, i) => <Box key={box.title} {...box} turn={i} />)}</ol>
      </div>
    </div>
  );
}
