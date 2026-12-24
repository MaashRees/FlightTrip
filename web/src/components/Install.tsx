import { useEffect, useState } from 'react';
import { Icon } from './Icon';

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let saved: Prompt | null = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  saved = e as Prompt;
  dispatchEvent(new Event('installable'));
});

export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function Install() {
  const [prompt, setPrompt] = useState(saved);
  const [gone, setGone] = useState(installed);
  useEffect(() => {
    const ok = () => setPrompt(saved);
    const done = () => setGone(true);
    addEventListener('installable', ok);
    addEventListener('appinstalled', done);
    return () => { removeEventListener('installable', ok); removeEventListener('appinstalled', done); };
  }, []);
  if (gone || (!prompt && !isApple)) return null;
  if (!prompt) {
    return (
      <p className="install"><Icon name="phone" /><span>Pour l’installer : touche Partager dans ton navigateur, puis « Sur l’écran d’accueil ».</span></p>
    );
  }
  return (
    <button className="install" onClick={async () => {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') setGone(true);
      saved = null; setPrompt(null);
    }}><Icon name="phone" /><span>Installer FlightTrip sur cet appareil</span></button>
  );
}
