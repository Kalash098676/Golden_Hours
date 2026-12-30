import { useEffect, useRef, useState } from 'react';

export const wantsLessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Lets [data-reveal] elements appear when they are scrolled into view. Only elements that the
 * browser has reported as off the screen are hidden, so nothing is lost if this does not run.
 */
export function useReveal(page) {
  useEffect(() => {
    if (wantsLessMotion() || !window.IntersectionObserver) return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        target.classList.toggle('waiting', !isIntersecting);
        if (!isIntersecting) continue;
        target.classList.add('seen');
        observer.unobserve(target);
      }
    }, { rootMargin: '0px 0px 40px 0px' });
    const elements = page.current.querySelectorAll('[data-reveal]');
    elements.forEach((element) => observer.observe(element));
    return () => {
      observer.disconnect();
      elements.forEach((element) => element.classList.remove('waiting'));
    };
  }, [page]);
}

/**
 * Runs a canvas: sets its size, and calls draw(pen, scene, passedMs) for every
 * frame while it is on the screen. Without "running" it draws only when needed.
 * @param {(size: { width, height, ratio }) => object} build  prepares what stays the same between frames
 * @returns {{ canvas: object, redraw: () => void }}
 */
export function useCanvas(build, draw, running) {
  const canvas = useRef(null);
  const latest = useRef({});
  latest.current = { build, draw };
  const redraw = useRef(() => {});

  useEffect(() => {
    const element = canvas.current;
    const pen = element.getContext('2d');
    let scene = null;
    let frame = 0;
    let previous = null;
    let visible = false;

    function paint(passed) {
      if (!scene) return;
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, element.width, element.height);
      pen.drawImage(scene.roads, 0, 0);
      pen.setTransform(scene.ratio, 0, 0, scene.ratio, 0, 0);
      pen.lineCap = 'round';
      pen.lineJoin = 'round';
      latest.current.draw(pen, scene, passed);
    }
    function step(stamp) {
      const passed = Math.min(stamp - (previous ?? stamp), 100); // a hidden tab must not jump ahead
      previous = stamp;
      paint(passed);
      frame = requestAnimationFrame(step);
    }
    function start() {
      cancelAnimationFrame(frame);
      previous = null;
      if (running && visible) frame = requestAnimationFrame(step);
    }
    redraw.current = () => paint(0);

    const sizes = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width === 0 || height === 0) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = width * ratio;
      element.height = height * ratio;
      scene = { ratio, width, height, ...latest.current.build({ width, height, ratio }) };
      paint(0);
    });
    const screen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    });
    sizes.observe(element);
    screen.observe(element);
    return () => {
      sizes.disconnect();
      screen.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [running]);

  return { canvas, redraw: () => redraw.current() };
}

/** Counts up to a number once, when it is scrolled into view. */
export function useCount(value) {
  const element = useRef(null);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (wantsLessMotion()) return undefined;
    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      let start = null;
      const step = (stamp) => {
        start ??= stamp;
        const part = Math.min((stamp - start) / 1100, 1);
        setShown(value * (1 - (1 - part) ** 3));
        if (part < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);
  return [element, Math.round(shown)];
}
