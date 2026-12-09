/**
 * Studio for the learning video (not part of the app build).
 * Open with `npx vite` → /tools/video/index.html. render.mjs calls window.__render(t) for every
 * frame; ?t=SECONDS shows a single moment for checking.
 */
import { createRoot } from 'react-dom/client';
import '../../src/styles/index.css';
import './studio.css';
import Studio from './Studio';

createRoot(document.getElementById('root')!).render(<Studio />);
