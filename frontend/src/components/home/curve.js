// The line of the zigzag: one curve through all steps, always going down.

/** @param {[number, number][]} points  from top to bottom */
export function curvePath([first, ...rest]) {
  let [x, y] = first;
  return rest.reduce((path, [nextX, nextY]) => {
    const half = (nextY - y) / 2;
    const part = `C${x} ${y + half} ${nextX} ${nextY - half} ${nextX} ${nextY}`;
    [x, y] = [nextX, nextY];
    return path + part;
  }, `M${x} ${y}`);
}

/** How far along the line it reaches this height. pointAt(length) must only go down. */
export function lengthAtHeight(total, pointAt, height) {
  let [low, high] = [0, total];
  while (high - low > 0.5) {
    const middle = (low + high) / 2;
    if (pointAt(middle).y < height) low = middle;
    else high = middle;
  }
  return high;
}
