import { useEffect, useRef } from 'react';
import { SEVERITIES } from '../../labels.js';
import { JOURNEY, SIGNAL_HELP } from './content.js';
import { curvePath, lengthAtHeight } from './curve.js';
import { wantsLessMotion } from './hooks.js';
import Scene from './Scenes.jsx';

const EYE_LEVEL = 0.6; // of the screen height: the line is drawn down to here
const CATCH_UP = 0.2; // part of the remaining way per frame, so the ambulance drives instead of jumping

/** The whole way of a patient as a zigzag. The texts never depend on the animation. */
export default function Journey() {
  const box = useRef(null);
  useEffect(() => {
    const root = box.current;
    const [track, done] = root.querySelectorAll('path');
    const ambulance = root.querySelector('.journey-ambulance');
    const steps = [...root.querySelectorAll('.journey-step')];
    const still = wantsLessMotion();
    let heights = [];
    let total = 0;
    let frame = 0;
    let driven = null; // how far the ambulance is; null: it starts where the page is

    function draw() {
      frame = 0;
      if (total === 0) return; // a link to a lower part scrolls before the line is measured
      const height = still ? Infinity : window.innerHeight * EYE_LEVEL - root.getBoundingClientRect().top;
      const goal = lengthAtHeight(total, (at) => done.getPointAtLength(at), height);
      if (still || driven === null || Math.abs(goal - driven) < 0.5) driven = goal;
      else {
        driven += (goal - driven) * CATCH_UP;
        frame = requestAnimationFrame(draw);
      }
      done.style.strokeDashoffset = total - driven;
      const { x, y } = done.getPointAtLength(driven);
      const [back, front] = [driven - 4, driven + 4].map((at) => done.getPointAtLength(Math.min(total, Math.max(0, at))));
      const angle = Math.atan2(front.y - back.y, front.x - back.x); // it turns with the line
      ambulance.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${angle}rad)`;
      steps.forEach((step, i) => step.classList.toggle('ahead', heights[i] > Math.min(height, y) + 1));
    }
    function measure() {
      const { left, top } = root.getBoundingClientRect();
      const points = steps.map((step) => {
        const dot = step.querySelector('.journey-dot').getBoundingClientRect();
        return [dot.left - left + dot.width / 2, dot.top - top + dot.height / 2];
      });
      heights = points.map(([, y]) => y);
      const path = curvePath(points);
      track.setAttribute('d', path);
      done.setAttribute('d', path);
      total = done.getTotalLength();
      done.style.strokeDasharray = total;
      driven = null;
      draw();
    }
    const onScroll = () => { frame ||= requestAnimationFrame(draw); };

    const sizes = new ResizeObserver(measure);
    sizes.observe(root);
    if (!still) window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      sizes.disconnect();
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="journey" ref={box}>
      <svg className="journey-line" aria-hidden="true"><path className="journey-track" /><path className="journey-done" /></svg>
      <b className="mini-ambulance journey-ambulance" aria-hidden="true" />
      <ol>
        {JOURNEY.map(({ scene, title, text, branch }, i) => (
          <li className="journey-step" key={title}>
            <span className="journey-dot" aria-hidden="true">{i + 1}</span>
            <div className="journey-card">
              <Scene name={scene} />
              <div><h3>{title}</h3><p>{text}</p></div>
              {branch && (
                <ul className="branch">
                  {Object.entries(SIGNAL_HELP).map(([severity, help]) => (
                    <li key={severity} className={`severity-${severity}`}><strong>{SEVERITIES[severity]}</strong> {help}</li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
