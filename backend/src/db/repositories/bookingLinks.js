// The public booking link of each hospital. The only lookup that goes over all areas: the code says which one it is.

import { DEFAULT_AREA } from '../../areas/geometry.js';

export const createBookingLinkRepository = (db) => ({
  /** @returns {Promise<{ areaId: string, hospitalName: string } | null>} */
  async find(bookingCode) {
    const found = await db.collection('hospitals').findOne({ bookingCode, active: true }, { projection: { areaId: 1, name: 1 } });
    return found && { areaId: found.areaId ?? DEFAULT_AREA, hospitalName: found.name };
  },
});
