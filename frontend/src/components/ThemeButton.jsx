import { chooseTheme, useTheme } from '../theme.js';
import Icon from './Icon.jsx';

/** Switches between light and dark. It names what a click does. */
export default function ThemeButton({ className = 'theme-button', withWord = false }) {
  const next = useTheme() === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? 'Dark theme' : 'Light theme';
  return (
    <button type="button" className={className} title={label} aria-label={withWord ? undefined : label} onClick={() => chooseTheme(next)}>
      <Icon name={next === 'dark' ? 'moon' : 'sun'} />{withWord && <span className="word">{label}</span>}
    </button>
  );
}
