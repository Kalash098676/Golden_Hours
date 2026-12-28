import { useState } from 'react';

/**
 * The small form shown over the map after choosing a place.
 * fields: [{ name, label, options: [[value, text], ...], wide? }]
 */
export default function MapForm({ title, fields, submitLabel, disabled, onSubmit, onCancel }) {
  // Remember positions in the lists, so values keep their type (number or text).
  const [chosen, setChosen] = useState(() => fields.map(() => 0));
  const [sending, setSending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSending(true); // a double click must not send the form twice
    await onSubmit(Object.fromEntries(fields.map(({ name, options }, i) => [name, options[chosen[i]][0]])));
    setSending(false);
  }

  return (
    <form className="map-form" onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onCancel()}>
      <h2>{title}</h2>
      {fields.map(({ name, label, options, wide }, i) => (
        <label key={name} className={wide ? 'wide' : undefined}>
          {label}
          <select
            value={chosen[i]}
            onChange={(event) => setChosen(chosen.with(i, Number(event.target.value)))}
            autoFocus={i === 0}
          >
            {options.map(([value, text], index) => <option key={value} value={index}>{text}</option>)}
          </select>
        </label>
      ))}
      <button type="button" onClick={onCancel}>Cancel</button>
      <button type="submit" className="primary" disabled={disabled || sending}>{submitLabel}</button>
    </form>
  );
}
