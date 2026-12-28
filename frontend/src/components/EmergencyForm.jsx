import { useState } from 'react';
import { SEVERITIES, TYPES } from '../labels.js';

export default function EmergencyForm({ disabled, onSubmit, onCancel }) {
  const [type, setType] = useState('accident');
  const [severity, setSeverity] = useState(1);
  const [sending, setSending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSending(true); // a double click must not create two emergencies
    await onSubmit({ type, severity });
    setSending(false);
  }

  return (
    <form className="emergency-form" onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onCancel()}>
      <h2>New emergency</h2>
      <label>
        Type
        <select value={type} onChange={(event) => setType(event.target.value)} autoFocus>
          {Object.entries(TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>
        Severity
        <select value={severity} onChange={(event) => setSeverity(Number(event.target.value))}>
          {Object.entries(SEVERITIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button type="button" onClick={onCancel}>Cancel</button>
      <button type="submit" className="primary" disabled={disabled || sending}>Send ambulance</button>
    </form>
  );
}
