import './ui/next/next.css';
import { Session } from './ui/session';

document.body.classList.add('nx-theme');
const app = document.getElementById('app')!;
const session = new Session(app);
void session.showTitle();

// Offline play: only in production builds served over http(s).
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
