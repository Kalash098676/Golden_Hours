import { getChosenArea } from './area.js';
import { servers, socketUrl } from './server.js';
import { endSession, getSession } from './session.js';

const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 8000;
const SILENT_MS = 5000; // the server sends something 5 times per second, also while paused
const NOT_LOGGED_IN = 4401; // the server's close code for a bad or expired login

/**
 * Opens a WebSocket, logs in, and reconnects by itself. It waits longer after
 * each failure, so a stopped server is not flooded. A phone without network can
 * look connected for minutes, so silence counts as a lost connection too.
 * @returns {{ send: (type: string, payload?: object) => void, close: () => void }}
 */
export function openSocket({ onMessage, onStatus }) {
  let socket;
  let retryTimer;
  let watch;
  let retryDelay = FIRST_RETRY_MS;
  let closed = false;

  function send(type, payload) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, payload }));
  }

  function connect() {
    onStatus('connecting');
    const server = servers.get();
    let loggedIn = false;
    const current = new WebSocket(socketUrl());
    socket = current;
    let lost = false;
    let lastMessage = 0;
    current.onopen = () => {
      if (closed) current.close();
      else send('auth', { token: getSession()?.token, ...(getChosenArea() && { area: getChosenArea() }) });
    };
    current.onmessage = (event) => {
      if (closed || lost) return;
      lastMessage = Date.now();
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'auth.ended') { // the close code can get lost on the way
          lose({ code: NOT_LOGGED_IN });
          current.close();
          return;
        }
        if (message.type === 'auth.ok') {
          retryDelay = FIRST_RETRY_MS;
          loggedIn = true;
          onStatus('live');
          watch = setInterval(() => {
            if (Date.now() - lastMessage < SILENT_MS) return;
            lose({});
            current.close();
          }, 1000);
        }
        onMessage(message);
      } catch (error) {
        console.error('Could not handle a server message', error);
      }
    };
    function lose({ code }) {
      if (closed || lost) return;
      lost = true;
      clearInterval(watch);
      if (code === NOT_LOGGED_IN) {
        closed = true;
        endSession('Your login has expired. Please log in again.');
        return;
      }
      onStatus('offline');
      if (!loggedIn) servers.switchFrom(server); // it did not let us in, so perhaps the other one leads
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
    }
    current.onclose = lose;
  }

  connect();
  return {
    send,
    close() {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(watch);
      // Closing before it opens logs a browser warning, so onopen handles that case.
      if (socket.readyState === WebSocket.OPEN) socket.close();
    },
  };
}
