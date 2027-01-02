/** Passes a message about the simulation to the map. React state is updated separately. */
export function updateMap(map, { type, payload }) {
  if (type === 'snapshot') {
    map.applySnapshot(payload);
    map.setCongestion(payload.congestion);
  } else if (type === 'state') map.applyState(payload);
  else if (type === 'route.updated') map.setRoute(payload.ambulanceId, payload.route);
  else if (type === 'trip.updated') map.setTrip(payload);
  else if (type === 'emergency.updated') map.setEmergency(payload);
  else if (type === 'emergency.hidden') map.setEmergency({ ...payload, status: 'CANCELLED' }); // takes it off the map
  else if (type === 'traffic.updated') map.setCongestion(payload.congestion);
  else if (type === 'hospital.updated') map.setBeds(payload);
}
