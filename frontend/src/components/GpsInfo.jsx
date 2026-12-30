/** What the driver must know while this phone moves the ambulance. */
export default function GpsInfo({ text, screenOn }) {
  return (
    <>
      <p>{text.gpsActive}</p>
      <p><strong>{text.gpsStops}</strong></p>
      {screenOn !== null && <p className={screenOn ? 'muted' : 'notice'} role="status">{screenOn ? text.screenOn : text.screenOff}</p>}
    </>
  );
}
