// Made-up answers of OpenStreetMap: a grid of two-way streets, about 220 m apart, with signals at every fourth crossing.
// A crossing has the same id in every answer, like in the real one, so two areas that overlap share it.

const STEP = 0.002; // degrees
const idOf = (row, column) => row * 100_000 + column;

/**
 * @param {{ signals?: boolean, more?: (town) => object[] }} [options]  signals: false is a town where nobody has marked any.
 *   more: additional ways and rules, from { rows, columns, idOf }
 */
export function fakeOsm({ signals = true, more = () => [] } = {}) {
  const asked = [];
  const ask = async (server, { body, headers }) => {
    const [south, west, north, east] = body.get('data').match(/\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/).slice(1).map(Number);
    asked.push({ server, headers, box: [south, west, north, east] });
    const [rows, columns] = [[south, north], [west, east]].map(([low, high]) => {
      const first = Math.ceil(low / STEP);
      return Array.from({ length: Math.floor(high / STEP) - first + 1 }, (_, i) => first + i);
    });
    const street = (id, name, nodes, highway) => ({ type: 'way', id, nodes, tags: { highway, name } });
    const elements = [
      ...rows.map((row) => street(row, `Street ${row}`, columns.map((column) => idOf(row, column)), 'secondary')),
      ...columns.map((column) => street(1_000_000 + column, `Road ${column}`, rows.map((row) => idOf(row, column)), 'tertiary')),
      ...rows.flatMap((row) => columns.map((column) => ({
        type: 'node', id: idOf(row, column), lat: row * STEP, lon: column * STEP, ...(signals && row % 2 === 0 && column % 2 === 0 && { tags: { highway: 'traffic_signals' } }),
      }))),
      ...more({ rows, columns, idOf }),
    ];
    return Response.json({ osm3s: { timestamp_osm_base: '2027-01-01T00:00:00Z' }, elements });
  };
  return { ask, asked };
}

export const DELHI = [28.6139, 77.209];
export const MUMBAI = [19.076, 72.8777];
