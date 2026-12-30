import Icon from './Icon.jsx';

/** Says why a list is empty and what would fill it. */
export default function EmptyState({ icon, title, children }) {
  return <div className="empty"><Icon name={icon} /><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
