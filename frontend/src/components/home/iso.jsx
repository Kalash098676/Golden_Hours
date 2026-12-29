// Small building blocks for isometric pictures. x runs to the lower right,
// y to the lower left and z up. One unit is about the width of a road lane.

const UNIT = 40;
const FLAT = 0.866;

export const at = (x, y, z = 0) => [(x - y) * FLAT * UNIT, ((x + y) / 2 - z) * UNIT];
const points = (...corners) => corners.map((corner) => at(...corner).map((value) => value.toFixed(1)).join()).join(' ');
/** How far a CSS animation has to move something, as custom properties. */
export const move = (name, dx, dy) => {
  const [x, y] = at(dx, dy);
  return { [`--${name}x`]: `${x.toFixed(1)}px`, [`--${name}y`]: `${y.toFixed(1)}px` };
};

/** Colours for the top, the left face and the right face. */
export const PAINT = {
  petrol: ['#3f707d', '#28505c', '#1c3d48'],
  blue: ['#6fb1ff', '#1479f8', '#0e5cc4'],
  teal: ['#8fd0d8', '#4a9dab', '#357c8a'],
  white: ['#ffffff', '#dde9e8', '#b7cccd'],
  amber: ['#ffd48e', '#ffb547', '#dc9328'],
  green: ['#6fe0b8', '#19b982', '#118b61'],
  red: ['#ff9a97', '#ef5350', '#c33c39'],
  ground: ['#dde8e5', '#aec4c4', '#90abad'],
  night: ['#1d4551', '#11323c', '#0b252d'],
  dark: ['#4c666d', '#2c444b', '#203439'],
};

/** A flat shape on the ground. */
export function Ground({ x, y, w, d, z = 0, fill, ...rest }) {
  return <polygon points={points([x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z])} fill={fill} {...rest} />;
}

/** A patch on a left face (constant y) or a right face (constant x). */
const Left = ({ x, y, w, z, h, ...rest }) => <polygon points={points([x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h])} {...rest} />;
const Right = ({ x, y, d, z, h, ...rest }) => <polygon points={points([x, y, z], [x, y + d, z], [x, y + d, z + h], [x, y, z + h])} {...rest} />;

export function Box({ x, y, z = 0, w, d, h, paint = 'white' }) {
  const [top, left, right] = PAINT[paint];
  return (
    <g>
      <Left x={x} y={y + d} w={w} z={z} h={h} fill={left} />
      <Right x={x + w} y={y} d={d} z={z} h={h} fill={right} />
      <Ground x={x} y={y} w={w} d={d} z={z + h} fill={top} />
    </g>
  );
}

/** A building with rows of windows. Which ones are lit is fixed, so the picture never flickers. */
export function Building({ x, y, w, d, h, paint = 'petrol', glow = '#ffd48e' }) {
  const rows = Math.max(1, Math.floor(h / 0.5));
  const windows = [];
  const across = (size) => Math.max(1, Math.floor(size / 0.42));
  for (let row = 0; row < rows; row++) {
    const z = 0.2 + row * (h / rows);
    for (let i = 0; i < across(w); i++) {
      windows.push(<Left key={`l${row}-${i}`} x={x + (i + 0.28) * (w / across(w))} y={y + d} w={0.18} z={z} h={0.2} fill={(row * 3 + i * 5 + Math.round(x)) % 4 < 2 ? glow : '#ffffff55'} />);
    }
    for (let i = 0; i < across(d); i++) {
      windows.push(<Right key={`r${row}-${i}`} x={x + w} y={y + (i + 0.28) * (d / across(d))} d={0.18} z={z} h={0.2} fill={(row * 5 + i * 3 + Math.round(y)) % 4 < 1 ? glow : '#ffffff33'} />);
    }
  }
  return <g><Box x={x} y={y} w={w} d={d} h={h} paint={paint} />{windows}</g>;
}

export function Hospital({ x, y, w = 1.5, d = 1.2, h = 1.5 }) {
  const middle = x + w / 2;
  return (
    <g>
      <Building x={x} y={y} w={w} d={d} h={h} paint="white" glow="#8fd0d8" />
      <Left x={middle - 0.3} y={y + d} w={0.6} z={h - 0.62} h={0.56} fill="#ef5350" />
      <Left x={middle - 0.07} y={y + d} w={0.14} z={h - 0.56} h={0.44} fill="#fff" />
      <Left x={middle - 0.22} y={y + d} w={0.44} z={h - 0.41} h={0.14} fill="#fff" />
    </g>
  );
}

export function Tree({ x, y, s = 1 }) {
  const [cx, cy] = at(x, y);
  return (
    <g transform={`translate(${cx} ${cy}) scale(${s})`}>
      <rect x="-1.5" y="-9" width="3" height="9" fill="#7a5a3c" />
      <ellipse cy="-15" rx="9" ry="10" fill="#19b982" /><ellipse cx="-2.5" cy="-18" rx="5" ry="5.5" fill="#5fd9ae" />
    </g>
  );
}

function Wheels({ places, y }) {
  return places.map((x) => <ellipse key={x} cx={at(x, y, 0.08)[0]} cy={at(x, y, 0.08)[1]} rx="3.6" ry="4.6" fill="#0a1d23" />);
}

/** Drives along x. Its position is where it is drawn, so CSS can move it from there. */
export function Ambulance({ x, y, className, style }) {
  return (
    <g className={className} style={style}>
      <Ground x={x - 0.05} y={y - 0.03} w={1.35} d={0.62} fill="#081a20" opacity="0.28" />
      <Box x={x} y={y} z={0.1} w={0.88} d={0.52} h={0.62} />
      <Box x={x + 0.88} y={y} z={0.1} w={0.34} d={0.52} h={0.4} />
      <Right x={x + 1.22} y={y + 0.06} d={0.4} z={0.28} h={0.17} fill="#2f6fb5" />
      <Left x={x + 0.94} y={y + 0.52} w={0.2} z={0.28} h={0.16} fill="#2f6fb5" />
      <Left x={x} y={y + 0.52} w={1.22} z={0.2} h={0.08} fill="#ef5350" />
      <Left x={x + 0.36} y={y + 0.52} w={0.1} z={0.36} h={0.28} fill="#ef5350" />
      <Left x={x + 0.27} y={y + 0.52} w={0.28} z={0.45} h={0.1} fill="#ef5350" />
      <Wheels places={[x + 0.24, x + 0.96]} y={y + 0.52} />
      <g className="beacon"><Box x={x + 0.66} y={y + 0.06} z={0.72} w={0.12} d={0.18} h={0.1} paint="red" /></g>
      <g className="beacon beacon-late"><Box x={x + 0.66} y={y + 0.28} z={0.72} w={0.12} d={0.18} h={0.1} paint="blue" /></g>
    </g>
  );
}

/** Drives along y. */
export function Car({ x, y, paint = 'amber', className, style }) {
  return (
    <g className={className} style={style}>
      <Box x={x} y={y} z={0.08} w={0.42} d={0.8} h={0.2} paint={paint} />
      <Box x={x + 0.04} y={y + 0.18} z={0.28} w={0.34} d={0.42} h={0.16} paint="white" />
    </g>
  );
}

/** @param {string} className  its animation decides when the lamps change; "lamp-red" and "lamp-green" are the parts */
export function Signal({ x, y, className = 'light-red' }) {
  const [cx, cy] = at(x, y);
  return (
    <g className={`iso-signal ${className}`} transform={`translate(${cx} ${cy})`}>
      <rect x="-1.5" y="-44" width="3" height="44" fill="#5f7d84" />
      <rect x="-7" y="-72" width="14" height="32" rx="4" fill="#081a20" stroke="#5f7d84" />
      <circle cy="-63.5" r="4.6" fill="#ffffff1c" /><circle cy="-48.5" r="4.6" fill="#ffffff1c" />
      <g className="lamp-red"><circle cy="-63.5" r="11" fill="#ef5350" opacity="0.3" /><circle cy="-63.5" r="4.6" fill="#ff6b67" /></g>
      <g className="lamp-green"><circle cy="-48.5" r="11" fill="#19b982" opacity="0.35" /><circle cy="-48.5" r="4.6" fill="#3ff0b4" /></g>
    </g>
  );
}

export function Pin({ x, y, z = 0, fill = '#ef5350', children }) {
  const [cx, cy] = at(x, y, z);
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <ellipse className="pin-ring" rx="13" ry="7" fill="none" stroke={fill} strokeWidth="2" />
      <g className="float">
        <path d="M0 0C-4-9-13-15-13-25a13 13 0 0 1 26 0C13-15 4-9 0 0Z" fill={fill} />
        {children ?? <circle cy="-25" r="5" fill="#fff" />}
      </g>
    </g>
  );
}
