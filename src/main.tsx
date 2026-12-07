import { createRoot } from 'react-dom/client';
import { App, Boundary } from './ui/App';
import { Central } from './ui/Central';

// …/cube3/#central opens the TV central (read-only big screen); anything else is the phone app
const isCentral = () => location.hash.replace('#', '').toLowerCase() === 'central';
const root = createRoot(document.getElementById('root')!);
const render = () => root.render(<Boundary>{isCentral() ? <Central /> : <App />}</Boundary>);
render();
window.addEventListener('hashchange', render);
