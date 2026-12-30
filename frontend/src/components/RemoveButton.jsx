import { useState } from 'react';

/** Asks once more before doing something that cannot be undone by accident. */
export default function RemoveButton({ label, onConfirm }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" onClick={() => setAsking(true)}>{label}</button>;
  return (
    <span className="buttons">
      <button type="button" className="danger" autoFocus onClick={() => { setAsking(false); onConfirm(); }}>Yes, {label.toLowerCase()}</button>
      <button type="button" onClick={() => setAsking(false)}>Keep</button>
    </span>
  );
}
