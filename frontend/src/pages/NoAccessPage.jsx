/** The address exists, but this login may not open it. The server refuses its data in any case. */
export default function NoAccessPage({ own }) {
  return (
    <main className="page">
      <h1>Your login cannot open this page</h1>
      <p>It belongs to another role. If you need it, ask an administrator, or log out and use another login.</p>
      <div className="buttons"><button type="button" className="primary" onClick={() => { window.location.hash = `#/${own.path}`; }}>Open "{own.label}"</button></div>
    </main>
  );
}
