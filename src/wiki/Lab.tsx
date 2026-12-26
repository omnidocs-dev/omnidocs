import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import App from '../App';
import files from '../../wiki/orbit.json';
import '@xyflow/react/dist/style.css';
import '../styles.css';
import '../service-sketch.css';
import '../editor-sketch.css';
import './lab.css';

window.__OMNIDOCS_SNAPSHOT__ = { files, name: 'Orbit practice', demo: true };
const payment = location.hash === '#checkout';
const steps = payment
  ? [
      ['Checkout process', 'Open Checkout process under Processes.'],
      ['Authorize payment', 'Select Authorize payment on the canvas.'],
      ['', 'Payment Adapter handles this task. Find Commerce team under Owner.'],
    ]
  : [
      ['Containers', 'Open Containers L2.'],
      ['Edit workspace', 'Choose Edit workspace.'],
      [
        'Add item',
        'Choose Add item. Name it Order Monitor. Choose Application / Service, describe it, enter Go and save.',
      ],
      ['', 'Order Monitor is now in the practice model.'],
    ];
function Lab() {
  const [step, advance] = useState(0),
    [key, reset] = useState(0);
  const track = useCallback((view: string, selected: string | null, editing: boolean, added: boolean) => {
    if (payment) advance(view === 'checkout-process' ? (selected === 'payment-adapter' ? 2 : 1) : 0);
    else advance(added ? 3 : view !== 'containers' ? 0 : editing ? 2 : 1);
  }, []);
  useEffect(() => {
    if (step === steps.length - 1) {
      localStorage.setItem('orbit-practice-' + (payment ? 'checkout' : 'first'), 'complete');
      return;
    }
    function highlight() {
      const target = [...document.querySelectorAll('button,.djs-element')].find(
        (el) =>
          el.getAttribute('aria-label') === steps[step][0] ||
          el.textContent?.trim().startsWith(steps[step][0]) ||
          (step === 1 && payment && el.getAttribute('data-element-id') === 'Authorize')
      );
      if (!target) return;
      target.classList.add('practice-target');
      target.scrollIntoView({ block: 'nearest' });
      return target;
    }
    let element = highlight();
    const observer = new MutationObserver(() => {
      if (!element?.isConnected) element = highlight();
    });
    observer.observe(document.getElementById('root')!, { subtree: true, childList: true });
    return () => {
      observer.disconnect();
      element?.classList.remove('practice-target');
    };
  }, [step, key]);
  return (
    <>
      <div className="tour">
        <strong>
          Orbit lab · {step + 1}/{steps.length}
        </strong>
        <span role="status">{steps[step][1]}</span>
        <button
          onClick={() => {
            advance(0);
            reset((k) => k + 1);
          }}
        >
          Reset lab
        </button>
        <a href={'./index.html#' + (payment ? 'checkout' : 'first')}>Exit practice</a>
      </div>
      <App key={key} practice={track} />
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Lab />);
