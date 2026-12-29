// The texts of the home page. Numbers never stand here: they come from the saved experiments.

export const SECTIONS = [
  ['problem', 'The problem'], ['solution', 'Our solution'], ['how', 'How it works'], ['action', 'See it in action'], ['results', 'Results'], ['faq', 'FAQ'],
];

export const PROBLEMS = [
  {
    photo: 'traffic', icon: 'traffic', tone: 'amber', title: 'Traffic congestion',
    text: 'When every lane is full, nobody can make room. Even with its siren on, an ambulance moves only as fast as the cars in front.',
    alt: 'Hundreds of cars, buses and motorbikes fill a wide road in Bengaluru at peak hour',
  },
  {
    photo: 'signal', icon: 'signal', tone: 'red', title: 'Red traffic signals',
    text: 'A signal does not know that an ambulance is coming. The crew has to stop, or cross on red very carefully.',
    alt: 'A traffic signal shows red at a road junction in Kerala',
  },
  {
    photo: 'ambulance', icon: 'pin', tone: 'blue', title: 'Waiting in the wrong place',
    text: 'A free ambulance may be parked on the other side of the area. Then minutes are lost before it meets the first red light.',
    alt: 'An ambulance is parked under trees beside a street in Bengaluru',
  },
];

export const STEPS = [
  ['emergency', 'An emergency appears', 'The simulation creates a call: a place on the map, a type such as cardiac, and how urgent it is.'],
  ['identify', 'Find free ambulances', 'The system looks up which ambulances are free, and where each one is right now.'],
  ['choose', 'Choose the best one', 'It picks the ambulance that can arrive first by road. That is not always the closest one on the map.'],
  ['route', 'Plan the route', 'It works out the quickest way on real streets, with one-way rules and the expected traffic.'],
  ['corridor', 'Open a green corridor', 'For a critical patient, lights turn green shortly before the ambulance arrives, always through yellow first.'],
  ['drive', 'Drive to the hospital', 'The ambulance reaches the patient, then drives to a hospital that has a free bed and fits the case.'],
  ['measure', 'Measure the result', 'Every second is recorded, so the same call can be compared with and without our ideas.'],
];

export const FEATURES = [
  ['coverage', 1180, 720, 'Coverage map', 'Colours every road by the drive from the closest free ambulance, and shows better waiting spots.', 'Coverage map: roads coloured by the drive from the closest ambulance, with six planned waiting spots'],
  ['driver', 390, 780, 'Driver page', 'Only the driver’s own job and route, in English, Hindi or Kannada.', 'Driver page in Kannada on a phone, with the route and the current job'],
  ['signals', 808, 677, 'Two ambulances, one junction', 'The more urgent patient goes first, and the reason is shown on the map.', 'Two ambulances approach the same junction, and the caption explains which one goes first'],
  ['race', 1148, 510, 'Race the same trip twice', 'Normal signals on one side and a green corridor on the other. Everything else is equal.', 'Two maps side by side: with normal signals the ambulance has waited at red, with the green corridor it has not'],
];

export const TECHNOLOGY = [
  ['React + Vite', 'User interface', 'Builds the pages, panels and animations you see.', 'screen', 'blue'],
  ['Node.js + Express', 'Backend', 'Runs the city, checks every login and answers requests.', 'server', 'green'],
  ['MongoDB', 'Data storage', 'Keeps users, ambulances, trips and results.', 'data', 'green'],
  ['WebSockets', 'Live updates', 'Sends new positions to every screen several times a second.', 'live', 'amber'],
  ['Leaflet', 'Interactive maps', 'Lets you move, zoom and click on the city map.', 'map', 'blue'],
  ['OpenStreetMap', 'Road data', 'Real streets, one-way rules, signals and hospital names.', 'roads', 'amber'],
  ['Dijkstra and A*', 'Route calculation', 'Two well-known methods for finding the quickest way.', 'route', 'red'],
  ['Random Forest', 'Traffic prediction', 'Learns from simulated data how slow each road is by hour.', 'forest', 'green'],
];

export const USES = [
  ['emergency', 'Emergency-response planning', 'Try out a busy evening or a road closure before it happens.', 'Add calls and traffic jams to the simulation and watch the effect.'],
  ['station', 'Ambulance station placement', 'Compare possible parking places before a city pays for them.', 'Six waiting spots are planned for each hour and day type.'],
  ['traffic', 'Urban traffic management', 'See what green lights for ambulances cost all other drivers.', 'Measured in a separate experiment with assumed traffic.'],
  ['hospital', 'Hospital access', 'Find streets from which a hospital is too far away.', 'Not built yet. The map shows the drive from ambulances, not to hospitals.'],
  ['city', 'Smart-city planning', 'Test ideas on a digital copy of the streets first.', 'Works for one area: Indiranagar, Bengaluru.'],
];

export const FUTURE = [
  ['live', 'Real ambulance GPS', 'Follow real vehicles and, at first, only make suggestions.'],
  ['traffic', 'Live traffic data', 'Replace our assumptions with counts from real roads.'],
  ['hospital', 'Hospital connection', 'Know which beds and specialists are free right now.'],
  ['forest', 'Better predictions', 'Learn from past calls where help is needed most.'],
  ['signal', 'Real signal systems', 'Send requests through the city, with police in control.'],
  ['roads', 'More cities', 'Load the streets of another area and plan again.'],
];

export const COMPARISON = [
  ['Turns signals green for an ambulance', 'Yes, on real junctions', 'Only in simulation'],
  ['Shows where free ambulances should wait', 'Not described in the case study below', 'Yes, for each hour and day type'],
  ['Compares settings before anyone uses them', 'Not described for ambulances in the case study', 'Yes, with the same patients every time'],
  ['Reports what other drivers lose', 'Not described in the case study below', 'Yes, with assumed traffic'],
];

export const PILOT = [
  ['Watch first', 'Read a live GPS feed and only make suggestions. Compare them with what really happened.'],
  ['Use real data', 'Past calls, vehicle counts, real signal timings, and spots where ambulances may legally park.'],
  ['Connect through the city', 'Send requests to the existing signal controllers, which keep their own safety rules.'],
  ['Fail safely', 'If a GPS position is old or jumps, the request ends and the signal returns to normal.'],
  ['Police decide', 'Traffic police can cancel any request by hand, and every request is logged.'],
];

export const FAQ = [
  ['What is GoldenHour?', 'A computer simulation of ambulances in a real part of Bengaluru. It tests two ideas for reaching patients sooner: letting ambulances wait in better places, and turning traffic lights green for them. The name comes from the “golden hour”, the first hour after a serious injury, when fast treatment can matter most.'],
  ['Why is ambulance positioning important?', 'An ambulance that starts close to the patient has less road to drive. In our simulation, better waiting spots saved more time than green lights did.'],
  ['What is a green corridor?', 'A row of traffic lights that turn green one after another, just before the ambulance reaches them, so that it does not have to stop. In our simulation only critical patients get this. For serious patients a green light just stays on longer, and other patients get no help from signals.'],
  ['How does the system select an ambulance?', 'It compares how long each free ambulance would need by road and sends the one that arrives first. If more patients are waiting than ambulances are free, the most urgent patients go first.'],
  ['How does route calculation work?', 'The map is stored as crossings joined by streets. Each street has an expected driving time, which depends on its length, its type and the traffic at that hour. The computer then looks for the chain of streets with the smallest total time.'],
  ['What is Dijkstra’s algorithm?', 'A method for finding the quickest way. It explores outwards from the start in all directions, always continuing from the place it can reach soonest, until it arrives at the goal.'],
  ['What is A*?', 'A faster relative of Dijkstra’s algorithm. It also estimates how far the goal still is, so it searches mostly in the right direction. Both find an equally quick route.'],
  ['Does GoldenHour control actual traffic lights?', 'No. All lights, ambulances and patients here exist only in the simulation. It is not connected to any real signal, and it does not send real ambulances.'],
  ['Are the results based on real emergencies?', 'No. The roads are real, but calls, traffic and signal timings are simulated. The results show what happens in the simulation. They are not proof of time saved on real roads.'],
  ['Can a new hospital or more ambulances be added?', 'Yes. Fill in “Register your hospital” with the beds, the specialties and up to five ambulances. After an administrator approves it, the simulation uses them and each driver gets a login. For now they have to be in Indiranagar.'],
  ['Can this approach be used in other cities?', 'In principle, yes. OpenStreetMap covers most cities, so other streets can be loaded. The waiting spots would have to be planned again, and real use would need local data and the agreement of the authorities.'],
];

export const PHOTOS = [
  ['Trafic In Bangalore', 'https://commons.wikimedia.org/wiki/File:Trafic_In_Bangalore.jpg', 'Diptiprakashpalai', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  ['Vengalloor Junction', 'https://commons.wikimedia.org/wiki/File:Vengalloor_Junction,_Thodupuzha_DSC02638_05.jpg', 'Ranjithsiji', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
  ['Ambulance (2026) 04', 'https://commons.wikimedia.org/wiki/File:Ambulance_(2026)_04.jpg', 'Gpkp', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
];
