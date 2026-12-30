// Finds markers that would cover each other, so the map can show one with a
// count instead. Pure, so it is tested without a map.

/**
 * @param {{ id: string, x: number, y: number }[]} points  places on the screen, in pixels
 * @param {number} distance  closer than this belongs together, also through others in between
 * @returns {string[][]} only groups of two or more
 */
export function groupNear(points, distance) {
  const groups = [];
  const open = new Set(points);
  for (const first of points) {
    if (!open.delete(first)) continue;
    const group = [first];
    for (const member of group) { // grows while it is read
      for (const other of open) {
        if (Math.hypot(other.x - member.x, other.y - member.y) >= distance) continue;
        open.delete(other);
        group.push(other);
      }
    }
    if (group.length > 1) groups.push(group.map(({ id }) => id));
  }
  return groups;
}
