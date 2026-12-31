import { useEffect, useId, useRef, useState } from 'react';

const STEPS = { ArrowRight: 1, ArrowLeft: -1 };

/**
 * Shows one section at a time.
 * @param {{ key: string, label: string, count?: number, content: any }[]} tabs
 * @param {string} [first]  key of the tab that is open at the start
 */
export default function Tabs({ label, tabs, first = tabs[0].key }) {
  const [active, setActive] = useState(first);
  const id = useId();
  const list = useRef(null);
  const index = tabs.findIndex(({ key }) => key === active);

  useEffect(() => {
    // On a phone the row scrolls. This moves only the row, never the page.
    const row = list.current;
    const tab = row.children[index];
    row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.clientWidth) / 2;
  }, [index]);

  // Only the chosen tab is in the Tab order; the arrow keys move between them.
  function onKeyDown(event) {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + tabs.length) % tabs.length;
    setActive(tabs[next].key);
    list.current.children[next].focus();
  }

  return (
    <>
      <div className="tabs" role="tablist" aria-label={label} ref={list} onKeyDown={onKeyDown}>
        {tabs.map(({ key, label: text, count }) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${id}-${key}`}
            aria-controls={`${id}-panel`}
            aria-selected={key === active}
            tabIndex={key === active ? 0 : -1}
            onClick={() => setActive(key)}
          >
            {text}{count > 0 && <span className="count">{count}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${active}`}>{tabs[index].content}</div>
    </>
  );
}
