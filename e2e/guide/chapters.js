// The seven chapters of the video guide, in the order of the story: what is clicked, and what the viewer reads.
// Each group has its own simulation. In the second one, the hospital that registers later gets the patient.

import { randomBytes } from 'node:crypto';
import { wait } from './recorder.js';

const HOSPITAL = 'Sunrise Demo Hospital';
const HOSPITAL_PLACE = '80 Feet Road / Jeevan Bhima Nagar Main Road';
const AMBULANCE_PLACE = '80 Feet Road / 6th Main Road';
const PATIENT = [12.9712, 77.6440];
const hospitalPassword = randomBytes(12).toString('hex');

const button = (page, name) => page.getByRole('button', { name, exact: true });
const tab = (page, name) => page.getByRole('tab', { name });

async function logIn(page, username, password) {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button(page, 'Log in').click();
}

async function visitor({ page, camera }) {
  await page.goto('/#/demo');
  await button(page, 'Explore on my own').isEnabled();
  await wait(1500);
  const { step, click, clickAt, choose, point, type } = await camera();
  step('Open the live simulation', 'Anyone can do this without a login. "Play the story" explains one emergency. "Explore on my own" gives you the controls.');
  await wait(3500);
  await click(button(page, 'Explore on my own'));
  step('Look at the map', 'Green boxes are free ambulances, a purple H is a hospital, and the small lights are traffic signals. "Map key and filters" explains every symbol.');
  await wait(4500);
  step('Find a place', 'Search for a hospital, street or ambulance. "My location" shows where you are, and only you see it.');
  await type(page.getByRole('searchbox', { name: 'Search the map' }), 'Sujatha');
  await click(page.locator('.map-results button').first());
  await wait(2500);
  await click(button(page, 'Clear the search'));
  await click(button(page, 'All vehicles'));
  await wait(1500);
  step('Click where the patient is', 'A click on the map opens a small form at that place.');
  await clickAt(600, 455);
  await wait(1800);
  step('Say what happened', 'Choose the type and how serious it is. A critical patient gets the most help from signals.');
  await choose(page.getByLabel('Type'), { label: 'Cardiac' });
  await point(page.getByLabel('Severity'));
  await wait(2000);
  step('Send an ambulance', 'The ambulance that can be there first gets the call. The map shows its route.');
  await click(button(page, 'Send ambulance'));
  await wait(3500);
  step('Follow the trip', 'The Dispatch tab shows each emergency: to the patient, on scene, to the hospital.');
  await click(tab(page, 'Dispatch'));
  await wait(4500);
  step('See what the signals do', 'The Signals tab explains the help for each severity. You can switch the green corridor off to compare.');
  await click(tab(page, 'Signals'));
  await wait(4500);
  step('Make the city faster', 'With 10x, ten seconds pass in the city for each real second.');
  await click(button(page, '10x'));
  await wait(6000);
}

async function dispatcher({ page, camera, admin }) {
  await page.goto('/#/login');
  const { step, click, type, choose, clickAt } = await camera();
  step('Log in', 'Dispatchers and admins open the simulation that everyone shares.');
  await type(page.getByLabel('Username'), 'admin');
  await type(page.getByLabel('Password', { exact: true }), admin.password);
  await click(button(page, 'Log in'));
  await page.getByText('Random emergency').waitFor();
  step('The live map', 'Every dispatcher sees the same ambulances at the same time. "Live" in the menu means that the connection works.');
  await wait(4500);
  step('Add an emergency', 'Click the map at the place of the patient, or use "Random emergency" for a quick try.');
  await clickAt(480, 300);
  await wait(900);
  await choose(page.getByLabel('Severity'), { label: 'Serious' });
  await click(button(page, 'Send ambulance'));
  await wait(3500);
  step('Keep an ambulance in view', 'Click an ambulance in the list, and the map follows it. The panel shows its trip, and if its place is simulated or live GPS.');
  await click(page.locator('.fleet .busy button').first());
  await wait(4000);
  step('Find gaps in the city', 'Coverage colours each road by how long a free ambulance needs. "Show planned spots" marks better waiting spots with a P.');
  await click(tab(page, 'Coverage'));
  await click(button(page, 'Show planned spots'));
  await wait(4500);
  step('Check the traffic', 'Traffic shows the predicted slow roads. An admin can change the hour or add a traffic jam to see how routes change.');
  await click(tab(page, 'Traffic'));
  await click(page.getByLabel('Show predicted traffic'));
  await wait(4500);
}

async function race({ page, camera, admin }) {
  await page.goto('/#/login');
  await logIn(page, 'admin', admin.password);
  await page.getByRole('link', { name: 'Race' }).click();
  await button(page, 'Random place').isEnabled();
  await wait(1500);
  const { step, click, choose, type, clickAt, point } = await camera();
  step('Open Race', 'A race runs the same emergency twice: once with normal signals and once with the green corridor.');
  await wait(3500);
  step('Choose the emergency', 'Set the type, severity and speed. The same seed always gives the same race.');
  await choose(page.getByLabel('Type'), 'cardiac');
  await choose(page.getByLabel('Speed'), '30');
  await type(page.getByLabel('Seed'), '7');
  step('Choose the place', 'Click either map to place the patient.');
  const box = await page.locator('.race-maps .map').first().boundingBox();
  await clickAt(box.x + box.width * 0.62, Math.min(box.y + box.height * 0.6, 660));
  await wait(1500);
  step('Start the race', 'Both ambulances start together. Only the signals behave differently.');
  await click(button(page, 'Start race'));
  await page.locator('.race-maps').evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  const result = page.locator('.race-result');
  await result.waitFor();
  step('Read the result', 'The chart compares the total trip and the time spent at red lights. This is a simulation, not proof of real savings.');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await point(result.getByRole('heading').first());
  await wait(5500);
}

async function register({ page, camera, story }) {
  await page.goto('/#/register');
  await page.getByLabel('Nearest junction').waitFor();
  const { step, click, type, choose } = await camera();
  step('Open the registration', 'Anyone can open "Register your hospital". A hospital joins with one to five ambulances.');
  await wait(3000);
  step('Describe the hospital', 'Enter the name, the nearest junction, the beds, and what the hospital can treat.');
  await type(page.getByRole('textbox', { name: 'Name' }), HOSPITAL);
  await choose(page.getByLabel('Nearest junction'), { label: HOSPITAL_PLACE });
  await click(page.getByLabel('cardiac'));
  step('Add the ambulances', 'Choose where each ambulance waits. "Add another ambulance" adds one more.');
  await choose(page.getByLabel('Ambulance 1 waits at'), { label: AMBULANCE_PLACE });
  await wait(1200);
  step('Choose a password', 'It is only for this account. Do not use a password that you have anywhere else.');
  await type(page.getByLabel('Choose a password'), hospitalPassword);
  await wait(800);
  step('Send it for approval', 'Nothing changes on the live map yet. An admin has to approve the hospital first.');
  await click(button(page, 'Send for approval'));
  await page.getByRole('heading', { name: 'Waiting for approval' }).waitFor();
  step('Save the private link', 'Only this link shows the answer and your username. Copy it before you close the page.');
  await wait(1000);
  await click(button(page, 'Copy private link'));
  await wait(3500);
  story.statusPage = page.url();
}

async function admin({ page, camera, admin: { password } }) {
  await page.goto('/#/login');
  await logIn(page, 'admin', password);
  await page.getByText('Random emergency').waitFor();
  await page.locator('nav .count').waitFor();
  await wait(1000);
  const { step, click, point } = await camera();
  step('See that a hospital is waiting', 'The number next to Manage counts the requests. Only admins see this page.');
  await wait(2500);
  await click(page.getByRole('link', { name: 'Manage' }));
  await button(page, 'Approve').waitFor();
  step('Approve or reject', '"Approve" adds the hospital and its ambulances to the live map. "Reject" adds nothing.');
  await wait(2000);
  await click(button(page, 'Approve'));
  await page.getByText(`${HOSPITAL} approved.`).waitFor();
  await wait(2500);
  step('Manage hospitals', 'Change beds, close a hospital, or make a new password when a hospital has forgotten its own.');
  await click(tab(page, 'Hospitals'));
  await point(page.getByRole('listitem').filter({ hasText: HOSPITAL }));
  await wait(3500);
  step('Manage ambulances', 'Move an ambulance to another waiting spot, retire it, or add a new one.');
  await click(tab(page, 'Ambulances'));
  await wait(4000);
  step('Set the signals', 'Change how many seconds each junction stays green, yellow and red. Changes apply at once.');
  await click(tab(page, 'Signals'));
  await wait(4000);
}

async function hospital({ page, camera, story }) {
  await page.goto(story.statusPage);
  await page.locator('.big-name').waitFor();
  story.username = await page.locator('.big-name').innerText();
  const { step, click, type, choose, point } = await camera();
  step('Open your private link again', 'After the approval, it shows the username of your hospital.');
  await point(page.locator('.big-name'));
  await wait(2500);
  step('Log in', 'Use this username and the password that you chose.');
  await click(page.getByRole('link', { name: 'Go to the login' }));
  await type(page.getByLabel('Username'), story.username);
  await type(page.getByLabel('Password', { exact: true }), hospitalPassword);
  await click(button(page, 'Log in'));
  await page.getByRole('heading', { name: HOSPITAL }).waitFor();
  step('Your hospital at a glance', 'Free beds, patients on the way and ambulances on duty. You see only your own data.');
  await wait(4500);
  step('Add a driver', 'Each ambulance needs a driver. Without one, it gets no calls.');
  await choose(page.getByLabel('New driver for'), { index: 1 });
  await click(button(page, 'Add driver'));
  const login = page.locator('.new-password');
  await login.waitFor();
  story.driver = { username: await login.locator('strong').innerText(), password: await login.locator('.password').innerText() };
  step('Give the login to the driver', 'The password is shown only once. "Copy login" copies everything the driver needs.');
  await point(button(page, 'Copy login'));
  await wait(4500);
  step('Choose a demo plan', 'A plan only limits how many ambulances you can add. Nothing is sold, and nobody is charged.');
  await point(page.getByRole('button', { name: /^Choose / }).first());
  await wait(3500);
}

/** A phone and a hospital screen next to each other, both with the real app inside. */
const SIDE_BY_SIDE = `<!doctype html><title>Guide</title><style>
  body { margin: 0; display: grid; grid-template-columns: 376px 1fr; gap: 28px; box-sizing: border-box; height: 100vh; padding: 18px 28px; background: radial-gradient(circle at 15% 40%, #0d4a3a, transparent 50%), #0c111e; font: 600 17px Barlow, system-ui, sans-serif; color: #f3f6fc; }
  figure { display: grid; grid-template-rows: auto 1fr; gap: 10px; margin: 0; min-height: 0; }
  iframe { box-sizing: border-box; width: 100%; height: 100%; border: 8px solid #1f2942; border-radius: 14px; background: #070a12; }
  .phone iframe { border-radius: 34px; }
</style><figure class="phone">The driver's phone<iframe name="phone"></iframe></figure><figure>The hospital's screen<iframe name="hospital"></iframe></figure>`;

async function driver({ page, camera, story, api }) {
  await page.route('**/guide-frames', (route) => route.fulfill({ contentType: 'text/html', body: SIDE_BY_SIDE }));
  await page.goto('/guide-frames');
  const [phone, screen] = ['phone', 'hospital'].map((name) => page.frameLocator(`iframe[name="${name}"]`));
  const load = (name) => page.locator(`iframe[name="${name}"]`).evaluate((frame) => { frame.src = '/?guide#/login'; });
  // Both frames share the storage of the tab, so the hospital's login is taken out before the phone starts.
  await load('hospital');
  await logIn(screen, story.username, hospitalPassword);
  await screen.getByRole('heading', { name: HOSPITAL }).waitFor();
  await page.evaluate(() => sessionStorage.removeItem('goldenhour.session'));
  await load('phone');
  await phone.getByLabel('Username').waitFor();
  await wait(800);

  const { step, click, type, point } = await camera();
  step('Log in on the phone', 'The driver uses the login from the hospital. On the right, you see what the hospital sees at the same time.');
  await type(phone.getByLabel('Username'), story.driver.username);
  await type(phone.getByLabel('Password', { exact: true }), story.driver.password);
  await click(button(phone, 'Log in'));
  step('Confirm the ambulance', 'The page is made for a phone. It is also available in Hindi and Kannada.');
  const confirm = button(phone, 'Yes, this is my ambulance');
  await confirm.waitFor();
  await wait(2500);
  await click(confirm);
  step('Set the location', 'Use the GPS of the phone, tap the map, or let the simulator drive with demo mode.');
  await button(phone, 'Use demo mode').waitFor();
  await wait(2500);
  await click(button(phone, 'Use demo mode'));
  step('Go on duty', 'Only now can calls arrive. The hospital sees one ambulance on duty.');
  await click(button(phone, 'Go on duty'));
  await phone.getByRole('heading', { name: 'You are on duty' }).waitFor();
  await point(screen.locator('.facts > div').filter({ hasText: 'Ambulances on duty' }));
  await wait(3000);
  step('A call arrives', 'It appears by itself on the phone, and the hospital sees the patient with severity and arrival time.');
  await api('PATCH', '/simulation', { speed: 5 });
  await api('POST', '/emergencies', { type: 'cardiac', severity: 2, position: PATIENT });
  await phone.locator('.priority').waitFor();
  await wait(5500);
  step('Drive to the patient', 'The phone shows the arrival time and what the signals do. The video runs faster here.');
  await phone.getByText('Is this right?').waitFor();
  step('Check the patient', 'The driver confirms the severity or changes it. "Critical" asks for a reason.');
  await wait(1500);
  await click(phone.locator('.condition-choices').getByRole('button', { name: 'Critical' }));
  await phone.getByText('Why is the patient critical?').waitFor();
  await wait(1800);
  await click(button(phone, 'Strong chest pain'));
  step('The hospital is warned', 'A red box announces the critical patient, and the ambulance now gets the full green corridor.');
  const alert = screen.locator('.critical-alert');
  await alert.waitFor();
  await point(alert.getByRole('button', { name: 'Seen' }));
  await wait(3500);
  await api('PATCH', '/simulation', { speed: 10 });
  await click(alert.getByRole('button', { name: 'Seen' }));
  step('Bring the patient in', 'Every change of severity is written to the hospital\'s log. After the arrival, the driver is free for the next call.');
  await point(screen.getByRole('heading', { name: 'Incoming patients' }));
  await phone.getByText('No job right now.').waitFor({ timeout: 120_000 });
  await wait(1000);
  await point(screen.getByRole('heading', { name: 'Severity log' }));
  await wait(4500);
}

export const GROUPS = [
  [
    { key: 'visitor', name: 'Try it', who: 'Anyone, without a login', run: visitor },
    { key: 'dispatcher', name: 'Dispatch', who: 'Dispatcher or admin', run: dispatcher },
    { key: 'race', name: 'Race', who: 'Dispatcher or admin', run: race },
  ],
  [
    { key: 'register', name: 'Register', who: 'A new hospital', run: register },
    { key: 'admin', name: 'Approve', who: 'Admin', run: admin },
    { key: 'hospital', name: 'Hospital', who: 'Hospital account', run: hospital },
    { key: 'driver', name: 'Driver', who: 'Driver and hospital together', run: driver },
  ],
];
