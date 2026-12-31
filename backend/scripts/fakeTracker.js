// A FAKE GPS tracker, to try the receiving side without a vehicle. It drives a made-up route on our map and sends
// places in the format of Traccar. It accepts only a server on this computer, and its number starts with FAKE-.
//   node scripts/fakeTracker.js [number] [seconds between places] [address]
// TRACKER_SECRET is read from backend/.env. In Admin, give FAKE-1 to an ambulance to see it move.

import { pathToFileURL } from 'node:url';
import { astar } from '../src/core/routing/search.js';
import { distanceMeters } from '../src/core/geo.js';
import { pathGeometry } from '../src/core/routing/graph.js';

/** One message as Traccar forwards it, with only the fields that matter here. */
export function traccarMessage({ trackerId, position: [latitude, longitude], at, ignition = true, hdop = 1, ...more }) {
  return {
    device: { id: 1, name: 'FAKE TRACKER', uniqueId: trackerId },
    position: {
      id: 0, deviceId: 1, protocol: 'fake', serverTime: new Date(at).toISOString(), deviceTime: new Date(at).toISOString(), fixTime: new Date(at).toISOString(),
      outdated: false, valid: true, latitude, longitude, altitude: 0, speed: 0, course: 0, accuracy: 0, attributes: { ignition, ...(hdop && { hdop }) }, ...more,
    },
  };
}

/** Points along a line, so many metres apart. */
export function pointsAlong(line, meters) {
  const points = [line[0]];
  let left = meters;
  for (let i = 1; i < line.length; i++) {
    const [from, to] = [line[i - 1], line[i]];
    const length = distanceMeters(from, to);
    let at = left;
    for (; at <= length; at += meters) points.push(from.map((value, k) => value + ((to[k] - value) * at) / length));
    left = at - length;
  }
  return [...points, line.at(-1)];
}

async function main() {
  const [name = 'FAKE-1', seconds = '10', address = 'http://127.0.0.1:4000'] = process.argv.slice(2);
  const secret = process.env.TRACKER_SECRET?.trim();
  if (!['127.0.0.1', 'localhost'].includes(new URL(address).hostname)) throw new Error('The fake tracker sends only to a server on this computer.');
  if (!name.startsWith('FAKE-')) throw new Error('The number of a fake tracker must start with FAKE-');
  if (!(Number(seconds) >= 1)) throw new Error('The seconds must be 1 or more');
  if (!secret) throw new Error('Set TRACKER_SECRET in backend/.env, and FLEET_MODE=real');
  const { loadGraph } = await import('../src/loadGraph.js');
  const graph = await loadGraph();
  const nodes = [...graph.nodes.keys()];
  const pick = () => nodes[Math.floor(Math.random() * nodes.length)];
  console.log(`FAKE tracker ${name}: a made-up drive, one place every ${seconds} s. Stop it with Ctrl+C.`);
  for (let from = pick(); ;) {
    const to = pick();
    const { edgeIds } = astar(graph, from, to) ?? { edgeIds: [] };
    if (edgeIds.length === 0) continue;
    for (const position of pointsAlong(pathGeometry(graph, edgeIds), 8 * Number(seconds))) { // about 30 km/h
      try {
        const response = await fetch(`${address}/api/tracker/positions`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify(traccarMessage({ trackerId: name, position, at: Date.now() })),
        });
        console.log(`${position.map((value) => value.toFixed(5)).join(', ')}  ${response.status} ${await response.text()}`);
      } catch (error) {
        console.error(`The server does not answer: ${error.message}`);
      }
      await new Promise((resolve) => { setTimeout(resolve, Number(seconds) * 1000); });
    }
    from = to;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main().catch((error) => { console.error(error.message); process.exitCode = 1; });
