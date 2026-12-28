// Manages WebSocket connections: who is connected, and sending to all of them.

import { WebSocket, WebSocketServer } from 'ws';

const HEARTBEAT_MS = 30_000;
const MAX_BUFFERED_BYTES = 1_000_000;

export function createHub({ server, allowedOrigins, getSnapshot }) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
    // Browsers let ANY website open a socket to localhost, so check who asks.
    verifyClient: ({ origin }) => allowedOrigins.includes(origin),
  });

  wss.on('connection', (socket) => {
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('error', (error) => console.warn('WebSocket error:', error.message));
    socket.send(JSON.stringify(getSnapshot()));
  });

  // A client that misses a whole ping cycle has gone away without saying so.
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, HEARTBEAT_MS);

  return {
    broadcast(message) {
      const text = JSON.stringify(message); // once, not once per client
      for (const socket of wss.clients) {
        // Skip slow clients: a newer update is coming in 200 ms anyway.
        if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < MAX_BUFFERED_BYTES) {
          socket.send(text);
        }
      }
    },
    close() {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close(1001, 'Server stopping');
      wss.close();
    },
  };
}
