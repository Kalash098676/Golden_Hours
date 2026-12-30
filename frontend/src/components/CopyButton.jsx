import { useEffect, useState } from 'react';

const SHOWN_MS = 4000;

/** Copies a text and says for a moment whether it worked. */
export default function CopyButton({ text, label, className }) {
  const [result, setResult] = useState('');
  useEffect(() => {
    if (!result) return undefined;
    const timer = setTimeout(() => setResult(''), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text); // missing without https
      setResult('Copied');
    } catch {
      setResult('Could not copy. Please select the text yourself.');
    }
  }
  return (
    <span className="copy">
      <button type="button" className={className} onClick={copy}>{label}</button>
      <span role="status">{result}</span>
    </span>
  );
}
