import { useState } from 'react';
import Icon from '../components/Icon.jsx';

/** A search field for a list, and a function that tells if some text matches it. */
export function useSearch(label) {
  const [words, setWords] = useState('');
  const field = (
    <label className="search">
      <Icon name="search" /><span className="sr-only">{label}</span>
      <input type="search" placeholder={label} value={words} onChange={(event) => setWords(event.target.value)} />
    </label>
  );
  const matches = (...texts) => texts.join(' ').toLowerCase().includes(words.trim().toLowerCase());
  return [field, matches];
}
