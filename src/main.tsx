import { createRoot } from 'react-dom/client';
import { App, Boundary } from './ui/App';

createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>);
