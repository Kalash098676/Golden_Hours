import { Ambulance, Building, Box, Car, Ground, Hospital, move, Signal, Tree } from './iso.jsx';

const ROAD = '#2d5762';
const LINE = '#ffffff66';

/** The city on the first screen. The timing of the lights and the drive is in home.css (one 12 second loop). */
export default function IsoCity() {
  return (
    <svg className="iso-city" viewBox="-292 -128 706 560" role="img" aria-label="Illustration: an ambulance drives through a small city. Two traffic lights turn from red to green just before it arrives, and it reaches the hospital.">
      <Box x={0} y={0} z={-0.45} w={12} d={8} h={0.45} paint="night" />
      <Ground x={0} y={3.9} w={12} d={1.5} fill={ROAD} />
      <Ground x={3.6} y={0} w={1.3} d={8} fill={ROAD} />
      <Ground x={8} y={0} w={1.3} d={8} fill={ROAD} />
      {[0.4, 1.4, 2.4, 5.4, 6.4, 7.2, 9.9, 10.9].map((x) => <Ground key={x} x={x} y={4.62} w={0.5} d={0.06} fill={LINE} />)}
      {[0.4, 1.4, 2.4, 6, 7].map((y) => [4.22, 8.62].map((x) => <Ground key={`${x}-${y}`} x={x} y={y} w={0.06} d={0.5} fill={LINE} />))}

      {/* The part of the road that is clear for the ambulance */}
      <Ground className="glow glow-1" x={0} y={4} w={4.9} d={1.3} fill="#19b982" />
      <Ground className="glow glow-2" x={4.9} y={4} w={6.6} d={1.3} fill="#19b982" />

      <Building x={0.4} y={0.4} w={1.3} d={1.3} h={2.6} paint="teal" />
      <Building x={2.1} y={0.5} w={1} d={1.1} h={1.5} />
      <Building x={0.4} y={2.2} w={1.1} d={1.1} h={1.2} paint="white" glow="#8fd0d8" />
      <Tree x={2} y={3.2} /><Tree x={2.8} y={3.3} s={0.8} />
      <Building x={5.3} y={0.3} w={1.1} d={1.2} h={3.1} />
      <Building x={6.7} y={0.5} w={0.9} d={1.1} h={2} paint="amber" glow="#fff" />
      <Building x={5.4} y={2.1} w={1.7} d={1.1} h={1.1} paint="teal" />
      <Tree x={7.5} y={3.3} />
      <Building x={9.8} y={0.3} w={1.5} d={1.1} h={2.1} />
      <Car x={3.7} y={1.4} paint="red" /><Car x={8.1} y={0.6} paint="amber" /><Car x={8.1} y={2.1} paint="blue" />
      <Hospital x={10} y={2.1} />

      <Signal x={3.4} y={3.7} className="light-1" />
      <Signal x={7.8} y={3.7} className="light-2" />
      <Ambulance x={-0.2} y={4.72} className="hero-ambulance" style={move('to', 10.6, 0)} />

      <Car x={4.4} y={6.1} paint="amber" /><Car x={8.8} y={6.3} paint="white" />
      <Building x={0.5} y={5.9} w={1.2} d={1.2} h={0.7} />
      <Tree x={2.4} y={6} /><Tree x={3} y={7} s={0.9} /><Tree x={2.2} y={7.2} s={0.8} />
      <Building x={5.4} y={5.9} w={1.8} d={1.2} h={0.6} paint="white" glow="#8fd0d8" />
      <Tree x={5.6} y={7.6} s={0.8} /><Tree x={7.4} y={7.5} />
      <Building x={9.9} y={6} w={1.4} d={1.2} h={0.7} paint="teal" />
      <Tree x={10} y={7.7} s={0.8} />
    </svg>
  );
}
