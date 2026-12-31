import { createRoot } from 'react-dom/client';
import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import '@fontsource/b612-mono/latin-400.css';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { refreshAccount } from './lib/account';
import './styles.css';

registerSW({ immediate: true });
refreshAccount();
createRoot(document.getElementById('root')!).render(<App />);
