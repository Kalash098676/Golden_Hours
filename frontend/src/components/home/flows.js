// The flow charts on the home page: what each kind of user does, step by step.
// "step" boxes have a text. A "question" has two answers: "on" leads to the next
// box, and "aside" explains what happens in the other case.

export const FLOWS = [
  {
    key: 'driver', name: 'Driver', summary: 'The driver confirms how the patient is. Everything else happens by itself.',
    boxes: [
      { kind: 'start', title: 'Log in on a phone', text: 'Then confirm the ambulance, set your location and go on duty.' },
      { kind: 'question', title: 'New job?', on: 'Yes', aside: ['No', 'Keep the page open. A new job appears by itself.'] },
      { kind: 'step', title: 'See patient and route', text: 'The page also says how much the traffic lights help, and why.' },
      { kind: 'question', title: 'As urgent as reported?', on: 'Yes', aside: ['No', 'Choose Critical, Serious or Normal. Critical needs a reason.'] },
      { kind: 'step', title: 'Drive to the hospital', text: 'The page shows the way and the time until arrival.' },
      { kind: 'end', title: 'At the hospital', text: 'The job closes, and the ambulance is free for the next call.' },
    ],
    link: ['#/login', 'Log in as a driver'],
  },
  {
    key: 'dispatcher', name: 'Dispatcher', summary: 'The dispatcher adds calls and watches the whole city. The system chooses the ambulance.',
    boxes: [
      { kind: 'start', title: 'Log in to the live map', text: 'All ambulances, hospitals and signals are on one map.' },
      { kind: 'step', title: 'Add an emergency', text: 'Click the place, then choose the type and how urgent it is.' },
      { kind: 'question', title: 'Ambulance free?', on: 'Yes', aside: ['No', 'The call waits. The most urgent patient goes first.'] },
      { kind: 'step', title: 'The best one is sent', text: 'It is the one that can arrive first by road. How much signals help depends on the patient.' },
      { kind: 'question', title: 'Gap on the map?', on: 'No', aside: ['Yes', 'The page suggests a move. The dispatcher decides.'] },
      { kind: 'end', title: 'Compare the times', text: 'Races and analytics show how much time was saved.' },
    ],
    link: ['#/login', 'Log in as a dispatcher'],
  },
  {
    key: 'visitor', name: 'Visitor', summary: 'Anyone can try the simulation in the browser, without a login.',
    boxes: [
      { kind: 'start', title: 'Open the simulation', text: 'It runs on your own device. Nothing has to be installed.' },
      { kind: 'question', title: 'Try it yourself?', on: 'Yes', aside: ['No', 'Play the story: one emergency, explained step by step.'] },
      { kind: 'step', title: 'See the coverage', text: 'Light roads are far away from every free ambulance.' },
      { kind: 'step', title: 'Show planned spots', text: 'The colours change, and a table compares both.' },
      { kind: 'step', title: 'Add an emergency', text: 'Click the map where the patient is.' },
      { kind: 'end', title: 'Watch the trip', text: 'An ambulance drives off, and signals help if the patient is critical or serious.' },
    ],
    link: ['#/demo', 'Open the simulation'],
  },
  {
    key: 'hospital', name: 'Hospital', summary: 'A hospital can join the simulation with up to five ambulances.',
    boxes: [
      { kind: 'start', title: 'Fill in the form', text: 'Name, place, beds and ambulances. No login needed.' },
      { kind: 'step', title: 'Save your private link', text: 'It is the only way to see the answer.' },
      { kind: 'question', title: 'Approved?', on: 'Yes', aside: ['No', 'The link shows if the request is still waiting or was rejected.'] },
      { kind: 'step', title: 'Log in as the hospital', text: 'See free beds, your ambulances and the patients on their way to you.' },
      { kind: 'step', title: 'Add your drivers', text: 'Each driver gets an own username and password.' },
      { kind: 'end', title: 'Drivers start', text: 'They log in, set their location and go on duty.' },
    ],
    link: ['#/register', 'Register a hospital'],
  },
];
