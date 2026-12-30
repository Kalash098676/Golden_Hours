import { useEffect, useRef, useState } from 'react';
import guide from '../../data/guide.json';
import { formatDuration } from '../../labels.js';
import { stepAt, subtitles } from './guide.js';
import { wantsLessMotion } from './hooks.js';

const indexOf = (key) => Math.max(0, guide.findIndex((chapter) => chapter.key === key));

/** One video with its steps. A click on a step jumps to it. */
function Chapter({ chapter, number, autoPlay, onEnd }) {
  const { key, name, who, seconds, steps } = chapter;
  const video = useRef(null);
  const list = useRef(null);
  const [step, setStep] = useState(0);
  const play = () => video.current.play().catch(() => {}); // the browser may want another click

  useEffect(() => {
    const film = video.current;
    // For full screen, where the list of steps is not visible.
    const track = film.addTextTrack('subtitles', 'English', 'en');
    const showInFullScreen = () => { track.mode = document.fullscreenElement === film ? 'showing' : 'hidden'; };
    showInFullScreen();
    for (const { from, to, text } of subtitles(chapter)) track.addCue(new VTTCue(from, to, text));
    document.addEventListener('fullscreenchange', showInFullScreen);
    if (autoPlay) play();
    return () => {
      document.removeEventListener('fullscreenchange', showInFullScreen);
      track.mode = 'disabled';
    };
  }, [chapter, autoPlay]);

  useEffect(() => {
    // Scrolls only the list, never the page.
    const box = list.current;
    const item = box.children[step];
    box.scrollTo({ top: item.offsetTop - (box.clientHeight - item.clientHeight) / 2, behavior: wantsLessMotion() ? 'auto' : 'smooth' });
  }, [step]);

  function jump(to) {
    video.current.currentTime = steps[to].at + 0.05;
    play();
  }

  return (
    <div className="guide-body">
      <video
        ref={video}
        src={`/guide/${key}.webm`}
        poster={`/guide/${key}.jpg`}
        width="1280"
        height="720"
        controls
        muted
        playsInline
        preload="metadata"
        aria-label={`Chapter ${number}, ${name}: ${formatDuration(seconds)} minutes, without sound. The steps are listed next to it.`}
        onTimeUpdate={(event) => setStep(stepAt(steps, event.currentTarget.currentTime))}
        onEnded={onEnd}
      />
      <div className="guide-steps">
        <p className="small">{who}</p>
        <ol ref={list}>
          {steps.map(({ title, text }, i) => (
            <li key={title} aria-current={i === step ? 'step' : undefined}>
              <button type="button" onClick={() => jump(i)}><span aria-hidden="true">{i + 1}</span><strong>{title}</strong></button>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/**
 * The filmed chapters. One starts after the other, but nothing plays when the page opens.
 * @param {string} [first]  key of the chapter to show first
 */
export default function GuidePlayer({ first }) {
  const [{ index, round }, setChosen] = useState({ index: indexOf(first), round: 0 });
  const choose = (next) => setChosen((old) => ({ index: next, round: old.round + 1 }));

  return (
    <div className="guide">
      <div className="guide-chapters" role="group" aria-label="Chapters">
        {guide.map(({ key, name, seconds }, i) => (
          <button key={key} type="button" aria-pressed={i === index} onClick={() => choose(i)}>
            <strong>{i + 1}. {name}</strong><span>{formatDuration(seconds)}</span>
          </button>
        ))}
      </div>
      {/* A new key for each choice, so that every chapter starts with its first step. */}
      <Chapter key={round} chapter={guide[index]} number={index + 1} autoPlay={round > 0} onEnd={() => { if (index + 1 < guide.length) choose(index + 1); }} />
    </div>
  );
}
