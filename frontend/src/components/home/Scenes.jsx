import { Ambulance, at, Box, Building, Car, Ground, Hospital, move, Pin, Signal, Tree } from './iso.jsx';

const ROAD = '#3a4a7c';
const Tile = ({ paint = 'ground' }) => <Box x={0} y={0} z={-0.25} w={3} d={3} h={0.25} paint={paint} />;
const Road = () => <><Ground x={0} y={1.5} w={3} d={0.9} fill={ROAD} /><Ground x={0.2} y={1.93} w={0.5} d={0.05} fill="#fff" /><Ground x={1.2} y={1.93} w={0.5} d={0.05} fill="#fff" /><Ground x={2.2} y={1.93} w={0.5} d={0.05} fill="#fff" /></>;
const path = (...places) => places.map((place, i) => `${i ? 'L' : 'M'}${at(...place).join(' ')}`).join('');

/** One small picture for each step and each use. All are drawings, not photos of the app. */
const SCENES = {
  emergency: <><Building x={0.3} y={0.4} w={1.1} d={1.1} h={1.1} paint="indigo" /><Tree x={0.7} y={2.4} /><Pin x={2} y={1.7}><path d="M0-32v8M0-20.5v.5" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" /></Pin></>,
  identify: <><Ambulance x={0.2} y={0.4} /><Ambulance x={1.5} y={1.2} /><Ambulance x={0.3} y={2.1} />{[[0.8, 0.7], [2.1, 1.5], [0.9, 2.4]].map(([x, y], i) => <ellipse key={i} className={`pin-ring wait-${i}`} cx={at(x, y)[0]} cy={at(x, y)[1]} rx="24" ry="13" fill="none" stroke="#7c9cff" strokeWidth="2.5" />)}</>,
  choose: <><Road /><Box x={0.4} y={0.2} w={1.8} d={0.12} h={1.1} paint="slate" />{[['#2bd992', 0.55], ['#8fa9ae', 1], ['#8fa9ae', 1.35]].map(([fill, width], i) => { const [x, y] = at(0.55, 0.32, 0.92 - i * 0.28); return <rect key={i} x={x} y={y} width={width * 26} height="6" rx="3" fill={fill} transform={`skewY(30) translate(0 ${-x * Math.tan(Math.PI / 6)})`} />; })}<Ambulance x={0.9} y={1.7} /><g transform={`translate(${at(1.4, 1.9, 1.25).join(' ')})`}><g className="float"><circle r="11" fill="#2bd992" /><path d="m-5 0 3.5 4L5-4" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></g></g></>,
  route: <><Ground x={0} y={0.5} w={3} d={0.5} fill={ROAD} /><Ground x={0} y={2} w={3} d={0.5} fill={ROAD} /><Ground x={0.4} y={0} w={0.5} d={3} fill={ROAD} /><Ground x={2} y={0} w={0.5} d={3} fill={ROAD} /><path className="dash" d={path([0.65, 3], [0.65, 2.25], [2.25, 2.25], [2.25, 0.75], [3, 0.75])} fill="none" stroke="#7c9cff" strokeWidth="5" strokeLinejoin="round" /><Building x={1.1} y={1.15} w={0.7} d={0.7} h={0.6} paint="amber" glow="#fff" /><Pin x={2.8} y={0.75} fill="#7c9cff" /></>,
  corridor: <><Road /><Ground className="glow glow-always" x={0} y={1.5} w={3} d={0.9} fill="#2bd992" /><Building x={0.3} y={0.2} w={0.9} d={0.8} h={0.9} /><Signal x={2.1} y={1.2} className="light-loop" /><Ambulance x={0.2} y={1.7} /></>,
  drive: <><Road /><Building x={0.2} y={0.3} w={0.8} d={0.8} h={0.7} paint="amber" glow="#fff" /><Hospital x={1.5} y={0.2} w={1.3} d={0.9} h={1.2} /><Ambulance x={0} y={1.7} className="scene-drive" style={move('to', 1.7, 0)} /><Tree x={0.7} y={2.8} s={0.8} /></>,
  measure: <>{[[0.3, 1.5, 'dark'], [0.95, 1.15, 'slate'], [1.6, 0.8, 'indigo'], [2.25, 0.5, 'green']].map(([x, h, paint]) => <Box key={x} x={x} y={1.2} w={0.45} d={0.6} h={h} paint={paint} />)}</>,
  station: <><Road /><Box x={0.3} y={0.2} w={1.7} d={0.9} h={0.8} paint="red" /><Tree x={2.6} y={0.7} /><Ambulance x={0.5} y={1.7} /></>,
  traffic: <><Road /><Ground x={1.1} y={0} w={0.9} d={3} fill={ROAD} /><Signal x={0.9} y={1.3} className="light-loop" /><Car x={1.3} y={0.2} paint="red" /><Car x={1.3} y={2.3} paint="blue" /></>,
  hospital: <><Road /><Hospital x={0.8} y={0.2} /><Tree x={0.4} y={1} /><Tree x={2.7} y={1} s={0.8} /></>,
  city: <><Building x={0.2} y={0.2} w={0.8} d={0.8} h={1.5} paint="indigo" /><Building x={1.3} y={0.2} w={0.7} d={0.8} h={1} paint="amber" glow="#fff" /><Building x={2.2} y={0.3} w={0.6} d={0.7} h={1.3} /><Road /><Tree x={0.6} y={2.8} s={0.8} /><Tree x={1.6} y={2.8} s={0.8} /></>,
};

export default function Scene({ name }) {
  return <svg className={`scene scene-${name}`} viewBox="-112 -66 224 208" aria-hidden="true"><Tile />{SCENES[name]}</svg>;
}

/** The same junction twice. With "clear" the light is already green when the ambulance arrives. */
export function Junction({ clear }) {
  return (
    <svg className={`junction ${clear ? 'junction-clear' : 'junction-normal'}`} viewBox="-190 -84 420 328" role="img" aria-label={clear ? 'Illustration: the light turns green before the ambulance arrives, and it drives through.' : 'Illustration: the ambulance stops at a red light and waits.'}>
      <Box x={0} y={0} z={-0.3} w={6} d={5} h={0.3} paint="ground" />
      <Ground x={0} y={1.9} w={6} d={1.4} fill={ROAD} />
      <Ground x={2.9} y={0} w={1.3} d={5} fill={ROAD} />
      {[0.3, 1.3, 4.6, 5.3].map((x) => <Ground key={x} x={x} y={2.57} w={0.45} d={0.06} fill="#fff" />)}
      <Ground x={2.62} y={1.95} w={0.1} d={1.3} fill="#fff" />
      {clear && <Ground className="glow glow-junction" x={0} y={1.9} w={6} d={1.4} fill="#2bd992" />}
      <Building x={0.3} y={0.3} w={1} d={1} h={1.5} paint="indigo" />
      <Building x={1.6} y={0.4} w={0.8} d={0.8} h={0.8} />
      <Building x={4.6} y={0.3} w={1.1} d={1} h={1.2} paint="amber" glow="#fff" />
      <Car x={3.05} y={0.2} paint="red" className="cross-car" style={move('to', 0, 4)} />
      <Signal x={2.6} y={1.7} className="junction-light" />
      <Ambulance x={0} y={2.68} className="junction-ambulance" style={{ ...move('stop', 1.3, 0), ...move('to', 4.7, 0) }} />
      <Tree x={0.7} y={4} /><Tree x={1.7} y={4.4} s={0.9} /><Building x={4.6} y={3.8} w={1} d={0.8} h={0.5} paint="white" glow="#9fb4ff" />
    </svg>
  );
}
