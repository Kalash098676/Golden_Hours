import { HOSPITAL_POINTS } from '../components/home/content.js';
import FlowChart from '../components/home/FlowChart.jsx';
import HomeFrame, { PageHead } from '../components/home/HomeFrame.jsx';
import Icon from '../components/Icon.jsx';

/** For hospitals with their own ambulances. */
export default function HospitalsPage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="hospitals">
      <PageHead title="For hospitals with their own ambulances">See who is coming, how urgent it is and when they arrive, before the ambulance is at your door.</PageHead>

      <section className="band band-light" id="view">
        <div className="hospital-view">
          <ul>
            {HOSPITAL_POINTS.map(([icon, title, text]) => <li key={title}><Icon name={icon} /><div><h2>{title}</h2><p>{text}</p></div></li>)}
          </ul>
          <figure>
            <img src="/features/hospital.webp" width="1000" height="760" alt="The hospital page of the app: free beds, two patients on their way with severity and arrival time, and the hospital’s ambulance and driver" />
            <figcaption className="small">The hospital page of the app, with simulated patients.</figcaption>
          </figure>
        </div>
      </section>

      <section className="band band-white" id="join">
        <header className="band-head"><h2>How to join</h2></header>
        <FlowChart only="hospital" />
      </section>

      <section className="band band-light" id="limits">
        <div className="join">
          <div>
            <h2>Try it with your hospital</h2>
            <p>This is a simulation. Patients, beds and traffic are made up, no real ambulance is sent, and nobody is charged. You choose your own area of up to 5 km around your hospital, with up to five ambulances at the start.</p>
          </div>
          <a className="cta" href="#/register">Register your hospital</a>
        </div>
      </section>
    </HomeFrame>
  );
}
