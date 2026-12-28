import { endSession, getSession } from './session.js';

const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 8000;
const NOT_LOGGED_IN = 4401; // the server's close code for a bad or expired login

/**
 * Opens a WebSocket, logs in, and reconnects by itself. It waits longer after
 * each failure, so a stopped server is not flooded.
 * @returns {{ send: (type: string, payload?: object) => void, close: () => void }}
 */
export function openSocket({ onMessage, onStatus }) {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  let socket;
  let retryTimer;
  let retryDelay = FIRST_RETRY_MS;
  let closed = false;

  function send(type, payload) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, payload }));
  }

  function connect() {
    onStatus('connecting');
    const current = new WebSocket(`${protocol}://${window.location.host}/ws`);
    socket = current;
    current.onopen = () => {
      if (closed) current.close();
      else send('auth', { token: getSession()?.token });
    };
    current.onmessage = (event) => {
      if (closed) return;
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'auth.ok') {
          retryDelay = FIRST_RETRY_MS;
          onStatus('live');
        }
        onMessage(message);
      } catch (error) {
        console.error('Could not handle a server message', error);
      }
    };
    current.onclose = ({ code }) => {
      if (closed) return;
      if (code === NOT_LOGGED_IN) {
        closed = true;
        endSession('Your login has expired. Please log in again.');
        return;
      }
      onStatus('offline');
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
    };
  }

  connect();
  return {
    send,
    close() {
      closed = true;
      clearTimeout(retryTimer);
      // Closing before it opens logs a browser warning, so onopen handles that case.
      if (socket.readyState === WebSocket.OPEN) socket.close();
    },
  };
}
