const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 8000;

/**
 * Opens a WebSocket that reconnects by itself, waiting longer after each
 * failure so a stopped server is not flooded. Returns a function to close it.
 */
export function openSocket({ onMessage, onStatus }) {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  let socket;
  let retryTimer;
  let retryDelay = FIRST_RETRY_MS;
  let closed = false;

  function connect() {
    onStatus('connecting');
    const current = new WebSocket(`${protocol}://${window.location.host}/ws`);
    socket = current;
    current.onopen = () => {
      if (closed) return current.close();
      retryDelay = FIRST_RETRY_MS;
      onStatus('live');
    };
    current.onmessage = (event) => {
      if (closed) return;
      try {
        onMessage(JSON.parse(event.data));
      } catch (error) {
        console.error('Could not handle a server message', error);
      }
    };
    current.onclose = () => {
      if (closed) return;
      onStatus('offline');
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
    };
  }

  connect();
  return () => {
    closed = true;
    clearTimeout(retryTimer);
    // Closing before it opens logs a browser warning, so onopen handles that case.
    if (socket.readyState === WebSocket.OPEN) socket.close();
  };
}
