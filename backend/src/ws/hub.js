// Manages WebSocket connections: who is connected, and what each one receives.

import { WebSocket, WebSocketServer } from 'ws';
import { clientAddress } from '../http/clientAddress.js';
import { createLimiter, visitorKey } from '../http/rateLimit.js';
import { scopeOf } from '../http/scope.js';
import { areaOf } from '../areas/manager.js';
import { DEFAULT_AREA } from '../areas/geometry.js';
import { visibleTo } from './visibility.js';

const HEARTBEAT_MS = 30_000;
const RACE_ROLES = ['admin', 'dispatcher'];
const AUTH_GRACE_MS = 250;
const MAX_BUFFERED_BYTES = 1_000_000;
export const NOT_LOGGED_IN = 4401; // our own close code, like HTTP 401
export const TOO_MANY = 4429; // like HTTP 429
const MAX_MESSAGES = 60; // in 10 seconds. A page sends a few in its whole life

/**
 * Everybody hears only of one area. It comes from the signed login, and only an admin may name another one.
 * @param {(areaId: string) => Promise<void>} [options.openArea]  starts it if it does not run yet
 * @param {(areaId: string) => object} options.getSnapshot
 */
export function createHub({ openArea, server, allowedOrigins, verifyToken, getSnapshot, getRaceMessages, ownerOf, authTimeoutMs = 5000, shadow = false, mayDecide = () => true, behindProxy = false, maxPerVisitor = 50 }) {
  const clients = new Map(); // logged-in socket -> { user, areaId, raceId, expiry }
  const open = new Map(); // visitor -> number of open sockets. After the login, each login counts for itself
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
    // Browsers let ANY website open a socket to localhost, so check who asks.
    verifyClient: ({ origin }) => allowedOrigins.includes(origin),
  });

  wss.on('connection', (socket, request) => {
    const address = clientAddress(request, behindProxy);
    let visitor = address;
    const enter = (key) => {
      visitor = key;
      open.set(key, (open.get(key) ?? 0) + 1);
      return open.get(key) <= maxPerVisitor;
    };
    const leave = () => {
      if (open.get(visitor) > 1) open.set(visitor, open.get(visitor) - 1);
      else open.delete(visitor);
    };
    const hasRoom = enter(address);
    socket.on('close', leave);
    socket.on('error', (error) => console.warn('WebSocket error:', error.message));
    if (!mayDecide()) {
      socket.close(1013, 'This server does not lead right now');
      return;
    }
    if (!hasRoom) {
      socket.close(TOO_MANY, 'Too many connections');
      return;
    }
    const messages = createLimiter({ max: MAX_MESSAGES, windowMs: 10_000 });
    socket.isAlive = true;
    let isEntering = false; // its area is just starting
    // After a busy moment the timer can be due before the login that has arrived already is read. So it waits a little more.
    let authTimer = setTimeout(() => { authTimer = setTimeout(() => socket.close(NOT_LOGGED_IN, 'Log in first'), AUTH_GRACE_MS); }, authTimeoutMs);

    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('close', () => {
      clearTimeout(authTimer);
      clearTimeout(clients.get(socket)?.expiry);
      clients.delete(socket);
    });
    socket.on('message', (data) => {
      if (messages.isBlocked('all')) {
        socket.close(TOO_MANY, 'Too many messages');
        return;
      }
      messages.add('all');
      const message = parse(data);
      const client = clients.get(socket);
      if (!client) {
        if (isEntering) return;
        isEntering = true;
        clearTimeout(authTimer);
        logIn(socket, message, (user) => { leave(); return enter(visitorKey(address, user)); });
      } else if (message?.type === 'race.subscribe' && RACE_ROLES.includes(client.user.role) && !scopeOf(client.user)) {
        client.raceId = String(message.payload?.raceId);
        for (const update of getRaceMessages(client.raceId, client.areaId)) send(socket, JSON.stringify(update));
      } else if (message?.type === 'race.unsubscribe') {
        client.raceId = null;
      } else {
        send(socket, JSON.stringify({ type: 'error', payload: { message: 'Unknown or forbidden message' } }));
      }
    });
  });

  // The token comes in the first message. In the URL it could end up in logs.
  async function logIn(socket, message, countFor) {
    const user = message?.type === 'auth' ? verifyToken(message.payload?.token) : null;
    if (!user || (shadow && user.role === 'driver')) { // in shadow mode no crew gets anything from us
      endLogin(socket, 'Invalid or expired login');
      return;
    }
    if (!countFor(user)) {
      socket.close(TOO_MANY, 'Too many connections');
      return;
    }
    const areaId = areaOf(user, typeof message.payload.area === 'string' ? message.payload.area : null);
    if (openArea) {
      try {
        await openArea(areaId);
      } catch (error) {
        send(socket, JSON.stringify({ type: 'error', payload: { message: error.status ? error.message : 'This area could not start', code: error.code } }));
        socket.close(1013, 'The area is not ready');
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) return;
      if (!verifyToken(message.payload.token)) { endLogin(socket, 'Login ended'); return; } // while the area was starting
    }
    const expiry = setTimeout(() => endLogin(socket, 'Login expired'), user.expiresAt - Date.now());
    clients.set(socket, { user, areaId, raceId: null, expiry });
    send(socket, JSON.stringify({ type: 'auth.ok', payload: { role: user.role } }));
    sendVisible(socket, user, areaId, getSnapshot(areaId));
  }

  // Some hosts, such as Render, lose the close code on the way. So a normal message says it first.
  function endLogin(socket, reason) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'auth.ended', payload: {} }));
    socket.close(NOT_LOGGED_IN, reason);
  }

  function parse(data) {
    try {
      return JSON.parse(data);
    } catch {
      return null;
    }
  }

  function send(socket, text) {
    // Skip slow clients: a newer update is coming in 200 ms anyway.
    if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < MAX_BUFFERED_BYTES) socket.send(text);
  }

  /** ownerOf: which hospital an ambulance of this area belongs to. */
  const ownersIn = (areaId) => ownerOf && ((ambulanceId) => ownerOf(ambulanceId, areaId));

  function sendVisible(socket, user, areaId, message) {
    const visible = visibleTo(user, message, ownersIn(areaId));
    if (visible) send(socket, JSON.stringify(visible));
  }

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
    /** To the people of one area. Nobody else ever gets it. */
    broadcast(message, areaId = DEFAULT_AREA) {
      let fullText = null; // once for everyone who may see it all
      for (const [socket, { user, areaId: own }] of clients) {
        if (own !== areaId) continue;
        const visible = visibleTo(user, message, ownersIn(areaId));
        if (visible) send(socket, visible === message ? (fullText ??= JSON.stringify(message)) : JSON.stringify(visible));
      }
    },
    sendToRace(raceId, message) {
      const text = JSON.stringify(message);
      for (const [socket, client] of clients) if (client.raceId === raceId) send(socket, text);
    },
    /** @param {string} [areaId]  only the pages of this area */
    count: (areaId) => (areaId === undefined ? clients.size : [...clients.values()].filter((client) => client.areaId === areaId).length),
    /** After a user was disabled or got a new password. */
    endSession(userId) {
      for (const [socket, { user }] of clients) if (user.id === userId) endLogin(socket, 'Login ended');
    },
    /** After somebody logged out: only the pages of this login. */
    endLogin(loginId) {
      for (const [socket, { user }] of clients) if (user.loginId === loginId) endLogin(socket, 'Logged out');
    },
    close() {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close(1001, 'Server stopping');
      wss.close();
    },
  };
}
