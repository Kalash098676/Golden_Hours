// Draws the recorded trips of the home page on a canvas.

export const COLOURS = { red: '#ff5a5f', yellow: '#ffb547', green: '#2bd992', blue: '#7c9cff', ink: '#050b1a', white: '#ffffff', slate: '#8a97b5' };

export function line(pen, points) {
  points.forEach(([x, y], i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
}

/** Draws all roads once. Each frame then only copies the picture. */
export function drawRoads(roads, { width, height, ratio, project, main, small }) {
  const canvas = document.createElement('canvas');
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const pen = canvas.getContext('2d');
  pen.scale(ratio, ratio);
  pen.lineCap = 'round';
  for (const isMain of [false, true]) {
    pen.strokeStyle = isMain ? main : small;
    pen.lineWidth = isMain ? 3.5 : 1.3;
    pen.beginPath();
    for (const road of roads) if (road.main === isMain) line(pen, road.line.map(project));
    pen.stroke();
  }
  return canvas;
}

export function badge(pen, [x, y], text, { fill, stroke, ink, size = 13 }) {
  pen.beginPath();
  pen.arc(x, y, size, 0, 2 * Math.PI);
  pen.fillStyle = fill;
  pen.fill();
  pen.strokeStyle = stroke;
  pen.lineWidth = 2.5;
  pen.stroke();
  pen.font = '600 14px Barlow, sans-serif';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = ink;
  pen.fillText(text, x, y + 0.5);
}

/** A ring that grows and fades, to draw the eye to a place. "part" runs from 0 to 1. */
export function ring(pen, [x, y], part, colour, size = 26) {
  pen.beginPath();
  pen.arc(x, y, 10 + size * part, 0, 2 * Math.PI);
  pen.globalAlpha = 0.7 * (1 - part);
  pen.strokeStyle = colour;
  pen.lineWidth = 3;
  pen.stroke();
  pen.globalAlpha = 1;
}

export function vehicle(pen, [x, y], { fill = COLOURS.white, stroke = COLOURS.ink, cross = COLOURS.red, size = 1 } = {}) {
  pen.save();
  pen.translate(x, y);
  pen.scale(size, size);
  pen.beginPath();
  pen.roundRect(-13, -9.5, 26, 19, 5);
  pen.fillStyle = fill;
  pen.fill();
  pen.strokeStyle = stroke;
  pen.lineWidth = 3;
  pen.stroke();
  pen.fillStyle = cross;
  pen.fillRect(-6, -2, 12, 4);
  pen.fillRect(-2, -6, 4, 12);
  pen.restore();
}

/** The same shapes as on the live map: red square, yellow diamond, green circle. */
export function light(pen, [x, y], colour) {
  pen.beginPath();
  if (colour === 'green') pen.arc(x, y, 8, 0, 2 * Math.PI);
  else if (colour === 'red') pen.rect(x - 7, y - 7, 14, 14);
  else {
    line(pen, [[x, y - 10], [x + 10, y], [x, y + 10], [x - 10, y]]);
    pen.closePath();
  }
  pen.shadowColor = COLOURS[colour];
  pen.shadowBlur = 14;
  pen.fillStyle = COLOURS[colour];
  pen.fill();
  pen.shadowBlur = 0;
  pen.strokeStyle = COLOURS.white;
  pen.lineWidth = 2;
  pen.stroke();
}
