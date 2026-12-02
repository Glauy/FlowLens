import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initializeAppearance } from './lib/appearance';

initializeAppearance();

createRoot(document.getElementById('root')!).render(<App />);
