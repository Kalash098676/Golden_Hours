import Logo from '../components/Logo.jsx';

export default function NotFoundPage() {
  return (
    <main className="centre-page">
      <div className="register">
        <Logo />
        <h1>Page not found</h1>
        <p>This address does not exist. It may be old or mistyped.</p>
        <div className="buttons">
          <a className="button primary" href="#/home">Home</a>
          <a className="button" href="#/demo">Live simulation</a>
        </div>
      </div>
    </main>
  );
}
