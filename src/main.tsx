import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initializeAppearance } from './lib/appearance';
import { StorageService } from './lib/storage';

initializeAppearance();

// Warm up the server SQLite workspace before any view mounts. Deep links straight
// into a workflow otherwise skip taxonomy initialization on the server.
void StorageService.initialize().catch(err => {
  console.warn('[FlowLens] Server storage initialization failed; views will retry on demand.', err);
});

createRoot(document.getElementById('root')!).render(<App />);
