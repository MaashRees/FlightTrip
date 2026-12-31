import { Suspense, lazy, useEffect } from 'react';
import { Route, Switch, useLocation } from 'wouter';
import { Home } from './pages/Home';
import { GuideNew } from './pages/GuideNew';
import { GuidePage } from './pages/GuidePage';
import { Help } from './pages/Help';
import { Account } from './pages/Account';
import { Device } from './pages/Device';
import { SharedGuide } from './pages/SharedGuide';
import { StepPage } from './pages/StepPage';
import { useScene } from './lib/scene';
import { isMember, useAccount } from './lib/account';
import { useAutoShare } from './lib/share';
import { useGuides } from './lib/store';
import { Planner } from './pages/Planner';
import { TripPage } from './pages/TripPage';

const Globe = lazy(() => import('./components/Globe')); // lourd : chargé après le texte

export function App() {
  const [path] = useLocation();
  const { flying } = useScene();
  useEffect(() => { scrollTo(0, 0); }, [path]); // scrollTo renvoie une promesse sur Chrome récent
  useAutoShare(useGuides(), isMember(useAccount()));
  return (
    <div className={flying ? 'layout flying' : 'layout'}>
      <div className="stage"><Suspense fallback={null}><Globe /></Suspense></div>
      <Switch>
        <Route path="/nouveau"><Planner /></Route>
        <Route path="/voyage/:id/modifier">{({ id }) => <Planner id={id} />}</Route>
        <Route path="/voyage/:id">{({ id }) => <TripPage id={id} />}</Route>
        <Route path="/aide"><Help /></Route>
        <Route path="/compte"><Account /></Route>
        <Route path="/appareil"><Device /></Route>
        <Route path="/partage/:id">{({ id }) => <SharedGuide id={id} />}</Route>
        <Route path="/carnet/nouveau"><GuideNew /></Route>
        <Route path="/carnet/:id">{({ id }) => <GuidePage id={id} />}</Route>
        <Route path="/carnet/:id/:step">{({ id, step }) => <StepPage id={id} step={step} />}</Route>
        <Route><Home /></Route>
      </Switch>
    </div>
  );
}
