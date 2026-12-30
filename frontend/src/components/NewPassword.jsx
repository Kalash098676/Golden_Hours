import { describeLogin } from '../labels.js';
import CopyButton from './CopyButton.jsx';

/**
 * The only moment when a password is visible, because the server keeps just a hash.
 * @param {string} receiver  who needs it, such as "the driver"
 */
export default function NewPassword({ username, password, receiver, onClose }) {
  const address = `${window.location.origin}${window.location.pathname}#/login`;
  return (
    <div className="new-password">
      <p role="status">New login for <strong>{username}</strong></p>
      <p className="password">{password}</p>
      <p className="muted">Give it to {receiver} now. The password is shown only once.</p>
      <div className="buttons">
        <CopyButton label="Copy login" className="primary" text={describeLogin({ username, password, address })} />
        <button type="button" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}
