import { useCallback, useEffect, useState } from 'react';
import {
  addAmbulance, addHospital, approveRegistration, makeBookingLink, getAmbulances, getHospitals, getNetwork, getRegistrations, getSignals,
  moveAmbulance, rejectRegistration, removeAmbulance, removeHospital, resetHospitalPassword, updateHospital, updateSignal,
} from '../api/rest.js';
import AdminOverview from '../components/AdminOverview.jsx';
import AreaList from '../components/AreaList.jsx';
import CopyButton from '../components/CopyButton.jsx';
import AuditLog from '../components/AuditLog.jsx';
import { NumberField, PlaceField, SpecialtyFields } from '../components/HospitalFields.jsx';
import EmptyState from '../components/EmptyState.jsx';
import NewPassword from '../components/NewPassword.jsx';
import PageHead from '../components/PageHead.jsx';
import RemoveButton from '../components/RemoveButton.jsx';
import CrewPhones from '../components/CrewPhones.jsx';
import TrackerForm from '../components/TrackerForm.jsx';
import VehicleLevels from '../components/VehicleLevels.jsx';
import Tabs from '../components/Tabs.jsx';
import UserList from '../components/UserList.jsx';
import { describeBeds } from '../labels.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { useMaps } from '../hooks/useMaps.js';
import { useSearch } from '../hooks/useSearch.jsx';

const DUTIES = { SIMULATED: ['Simulated', 'badge-blue'], ON: ['On duty', 'badge-green'], OFF: ['Off duty', ''], NEW: ['Waiting for its driver', 'badge-amber'] };

export default function AdminPage({ onRequests }) {
  const [data, setData] = useState(null);
  const [done, setDone] = useState('');
  const [link, setLink] = useState(null); // a booking link that was just made
  const [login, setLogin] = useState(null); // a password that was just made
  const { error, attempt } = useAttempt();
  const maps = useMaps();
  const [hospitalSearch, isHospital] = useSearch('Search hospitals');
  const [signalSearch, isSignal] = useSearch('Search junctions');

  const load = useCallback(async () => {
    const [ambulances, hospitals, signals, network, requests] = await Promise.all([
      getAmbulances(), getHospitals(), getSignals(), getNetwork(), getRegistrations(),
    ]);
    setData({ requests, ambulances, hospitals, signals, junctions: network.junctions });
    onRequests(requests.length);
  }, [onRequests]);
  useEffect(() => { attempt(load); }, [attempt, load]);

  /** Sends a change, then loads the lists again so they show what was saved. */
  async function change(message, request) {
    setDone('');
    const worked = await attempt(async () => {
      await request();
      await load();
    });
    if (worked) setDone(message);
    return worked;
  }

  async function resetPassword(id) {
    setDone('');
    setLogin(null);
    const answer = await attempt(() => resetHospitalPassword(id));
    if (answer) setLogin({ ...answer, id });
  }

  /** Makes a submit handler that reads the form's values by name. */
  const onSubmit = (message, request, { reset = false } = {}) => async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if ((await change(message, () => request(values))) && reset) form.reset();
  };

  if (!data) return <main className="page"><p className="muted" role="status">{error || 'Loading…'}</p></main>;
  const { requests, ambulances, hospitals, signals, junctions } = data;
  const placeOf = (values) => junctions.find(({ id }) => id === values.get('place')).position;

  const ambulanceForms = (
    <section>
      <ul className="rows">
        {ambulances.map(({ id, code, duty }) => (
          <li key={id}>
            <span className="row-name"><strong>{code}</strong>{DUTIES[duty] && <span className={`badge ${DUTIES[duty][1]}`}>{DUTIES[duty][0]}</span>}</span>
            <form onSubmit={onSubmit(`${code} moved.`, (values) => moveAmbulance(id, placeOf(values)))}>
              <PlaceField junctions={junctions} label={`Move ${code} to`} />
              <button type="submit">Move</button>
            </form>
            <RemoveButton label="Retire" onConfirm={() => change(`${code} retired.`, () => removeAmbulance(id))} />
          </li>
        ))}
      </ul>
      <form
        className="add-form"
        onSubmit={onSubmit('Ambulance added.', (values) => addAmbulance({ code: values.get('code').trim().toUpperCase(), position: placeOf(values) }), { reset: true })}
      >
        <label>New code<input name="code" placeholder="AMB-7" required /></label>
        <PlaceField junctions={junctions} label="Starts at" />
        <button type="submit" className="primary">Add ambulance</button>
      </form>
      <TrackerForm ambulances={ambulances} onChange={load} />
      <VehicleLevels ambulances={ambulances} onChange={load} />
      <CrewPhones ambulances={ambulances} onChange={load} />
    </section>
  );

  const hospitalForms = (
    <section>
      <p className="muted">{hospitals[0]?.bedsAt === undefined ? 'Specialties and bed counts are made up for this simulation.' : 'Saving a number of free beds confirms it for 2 hours. Leave it empty if you do not know it.'}</p>
      {hospitalSearch}
      <ul className="rows">
        {hospitals.filter(({ name, specialties }) => isHospital(name, ...specialties)).map(({ id, name, specialties, totalBeds, freeBeds, bedsAt, plan }) => (
          <li key={id}>
            <span><strong>{name}</strong><br /><span className="muted">{specialties.join(', ')}{bedsAt !== undefined && <><br />Beds: {describeBeds({ freeBeds, totalBeds, bedsAt })}</>}</span></span>
            <form
              key={`${totalBeds}-${freeBeds}`}
              onSubmit={onSubmit(`${name} updated.`, (values) => updateHospital(id, {
                totalBeds: Number(values.get('totalBeds')), ...(values.get('freeBeds') !== '' && { freeBeds: Number(values.get('freeBeds')) }),
              }))}
            >
              <NumberField label="Total beds" name="totalBeds" min="0" max="500" defaultValue={totalBeds} />
              <NumberField label="Free beds" name="freeBeds" min="0" max="500" defaultValue={freeBeds ?? ''} required={bedsAt === undefined} />
              <button type="submit">Save</button>
            </form>
            <span className="buttons">
              {bedsAt === undefined && <RemoveButton label="New booking link" onConfirm={async () => { const answer = await attempt(() => makeBookingLink(id)); if (answer) setLink({ id, ...answer }); }} />}
              {plan && <RemoveButton label="Reset password" onConfirm={() => resetPassword(id)} />}
              <RemoveButton label="Close" onConfirm={() => change(`${name} closed.`, () => removeHospital(id))} />
            </span>
            {link?.id === id && <p>Booking page for patients: <a href={`#/book/${link.code}`} target="_blank" rel="noreferrer">open</a> <CopyButton label="Copy booking link" text={`${window.location.origin}${window.location.pathname}#/book/${link.code}`} /></p>}
            {login?.id === id && <NewPassword {...login} receiver="the hospital" onClose={() => setLogin(null)} />}
          </li>
        ))}
      </ul>
      <form
        className="add-form"
        onSubmit={onSubmit('Hospital added.', (values) => addHospital({
          name: values.get('name'), specialties: values.getAll('specialties'),
          totalBeds: Number(values.get('totalBeds')), position: placeOf(values),
        }), { reset: true })}
      >
        <label>New hospital<input name="name" minLength="3" maxLength="60" required /></label>
        <PlaceField junctions={junctions} label="Near" />
        <NumberField label="Beds" name="totalBeds" min="1" max="500" defaultValue="5" />
        <SpecialtyFields />
        <button type="submit" className="primary">Add hospital</button>
      </form>
    </section>
  );

  const requestList = (
    <section>
      <p className="muted">Hospitals that filled in the public registration page. Approving adds the hospital, its ambulances and a login for the hospital, which then adds its own drivers.</p>
      {requests.length === 0 ? <EmptyState icon="check" title="No requests are waiting">Share the address of the <a href="#/register">registration page</a> with a hospital.</EmptyState> : (
        <ul className="rows">
          {requests.map(({ id, hospital: { name, specialties, totalBeds }, ambulances: asked, radiusKm }) => (
            <li key={id}>
              <strong>{name}</strong>
              <span className="muted">{specialties.join(', ')} · beds: {totalBeds} · ambulances: {asked.length}{radiusKm && ` · own area of ${radiusKm} km`}</span>
              <span className="buttons">
                <button type="button" className="primary" onClick={() => change(radiusKm ? `${name} approved. Its map is being built now, see Areas.` : `${name} approved. It is on the live map now.`, () => approveRegistration(id))}>Approve</button>
                <RemoveButton label="Reject" onConfirm={() => change(`${name} rejected.`, () => rejectRegistration(id))} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const signalForms = (
    <section>
      <p className="muted">Seconds per phase. The main road is phase 1 and the crossing road is phase 2.</p>
      {signalSearch}
      <ul className="rows">
        {signals.filter(({ name }) => isSignal(name)).map(({ junctionId, name, timings: { green, yellow, allRed } }) => (
          <li key={junctionId}>
            <strong>{name}</strong>
            <form
              onSubmit={onSubmit(`${name} updated.`, (values) => updateSignal(junctionId, {
                green: [Number(values.get('green1')), Number(values.get('green2'))],
                yellow: Number(values.get('yellow')), allRed: Number(values.get('allRed')),
              }))}
            >
              <NumberField label="Main green" name="green1" min="10" max="120" defaultValue={green[0]} />
              <NumberField label="Cross green" name="green2" min="10" max="120" defaultValue={green[1]} />
              <NumberField label="Yellow" name="yellow" min="3" max="6" defaultValue={yellow} />
              <NumberField label="All red" name="allRed" min="1" max="5" defaultValue={allRed} />
              <button type="submit">Save</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <main className="page">
      <PageHead title="Manage">Ambulances, hospitals, signals and logins. Changes apply at once and are saved.</PageHead>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="saved" role="status">{done}</p>
      {(maps.error || maps.work.error) && <p className="error" role="alert">{maps.error || maps.work.error}</p>}
      <p className={maps.work.id ? 'muted' : 'saved'} role="status">{maps.work.id ? `Building a map with this browser. ${maps.work.text}` : maps.work.done}</p>

      <Tabs
        label="What to manage"
        first={requests.length > 0 ? 'requests' : undefined}
        tabs={[
          { key: 'overview', label: 'Overview', content: <AdminOverview /> },
          { key: 'ambulances', label: 'Ambulances', count: ambulances.length, content: ambulanceForms },
          { key: 'hospitals', label: 'Hospitals', count: hospitals.length, content: hospitalForms },
          { key: 'requests', label: 'Requests', count: requests.length, content: requestList },
          { key: 'areas', label: 'Areas', count: maps.waiting, content: <AreaList maps={maps} /> },
          { key: 'signals', label: 'Signals', count: signals.length, content: signalForms },
          { key: 'users', label: 'Users', content: <UserList /> },
          { key: 'activity', label: 'Activity', content: <AuditLog /> },
        ]}
      />
    </main>
  );
}
