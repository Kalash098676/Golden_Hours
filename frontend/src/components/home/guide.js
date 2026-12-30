// Which step of the video guide belongs to a moment of the video.

/** The index of the last step that has started. The first step counts from the beginning. */
export const stepAt = (steps, second) => Math.max(0, steps.findLastIndex(({ at }) => at <= second));

/** When each step is shown as a subtitle: until the next one starts. */
export const subtitles = ({ steps, seconds }) => steps.map(({ at, title, text }, i) => ({
  from: i === 0 ? 0 : at, to: steps[i + 1]?.at ?? seconds, text: `${title}. ${text}`,
}));
