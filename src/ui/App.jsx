import { useEffect } from 'preact/hooks';
import { useHash, useWide, useObservable } from './hooks.js';
import { Overlays, toast, go } from './common.jsx';
import { Home } from './Home.jsx';
import { TripForm } from './TripForm.jsx';
import { Trip } from './Trip.jsx';
import { Area } from './Area.jsx';
import { Photo } from './Photo.jsx';
import { Markup } from './Markup.jsx';
import { Send } from './Send.jsx';
import { Receive } from './Receive.jsx';
import { About } from './About.jsx';
import { sender } from '../transfer.js';
import { startFolderSync } from '../desktop.js';

function route(hash) {
  const [path, qs] = hash.replace(/^#/, '').split('?');
  const q = new URLSearchParams(qs || '');
  const p = path.split('/').filter(Boolean);
  if (!p.length) return { name: 'home' };
  if (p[0] === 'new') return { name: 'new' };
  if (p[0] === 'trip' && p[2] === 'edit') return { name: 'edit', id: p[1] };
  if (p[0] === 'trip') return { name: 'trip', id: p[1] };
  if (p[0] === 'area') return { name: 'area', id: p[1] };
  if (p[0] === 'photo') return { name: 'photo', id: p[1] };
  if (p[0] === 'markup') return { name: 'markup', id: p[1] };
  if (p[0] === 'send') return { name: 'send', q };
  if (p[0] === 'receive') return { name: 'receive' };
  if (p[0] === 'about') return { name: 'about' };
  return { name: 'home' };
}

export function App() {
  const hash = useHash();
  const wide = useWide();
  const r = route(hash);
  const s = useObservable(sender);
  useEffect(() => { window.scrollTo(0, 0); }, [hash.split('?')[0]]);
  useEffect(() => { if (wide) startFolderSync(); }, [wide]);
  useEffect(() => { if (s.planReceived) toast(`New plan from computer: ${s.planReceived.name}`); }, [s.planReceived?.at]);
  let screen;
  switch (r.name) {
    case 'new': screen = <TripForm />; break;
    case 'edit': screen = <TripForm tripId={r.id} />; break;
    case 'trip': screen = <Trip id={r.id} />; break;
    case 'area': screen = <Area id={r.id} />; break;
    case 'photo': screen = <Photo id={r.id} />; break;
    case 'markup': screen = <Markup id={r.id} />; break;
    case 'send': screen = wide ? <Receive /> : <Send query={r.q} />; break;
    case 'receive': screen = wide ? <Receive /> : <Send query={new URLSearchParams()} />; break;
    case 'about': screen = <About />; break;
    default: screen = <Home />;
  }
  return (
    <div class={'app ' + (wide ? 'is-wide' : 'is-phone')}>
      {screen}
      <Overlays />
    </div>
  );
}
