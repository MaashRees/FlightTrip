import { Suspense, lazy, useEffect } from 'react';
import { Route, Switch, useLocation } from 'wouter';
import { Home } from './pages/Home';
import { useScene } from './lib/scene';
import { Planner } from './pages/Planner';
import { TripPage } from './pages/TripPage';

const Globe = lazy(() => import('./components/Globe')); // lourd : chargé après le texte

export function App() {
  const [path] = useLocation();
  const { flying } = useScene();
  useEffect(() => { scrollTo(0, 0); }, [path]); // scrollTo renvoie une promesse sur Chrome récent
  return (
    <div className={flying ? 'layout flying' : 'layout'}>
      <div className="stage"><Suspense fallback={null}><Globe /></Suspense></div>
      <Switch>
        <Route path="/nouveau"><Planner /></Route>
        <Route path="/voyage/:id/modifier">{({ id }) => <Planner id={id} />}</Route>
        <Route path="/voyage/:id">{({ id }) => <TripPage id={id} />}</Route>
        <Route><Home /></Route>
      </Switch>
    </div>
  );
}
