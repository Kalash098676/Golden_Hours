/** The title of a page, what it is for, and an optional action on the right. */
export default function PageHead({ title, action, children }) {
  return (
    <header className="title-bar">
      <div><h1>{title}</h1><p className="muted">{children}</p></div>
      {action}
    </header>
  );
}
