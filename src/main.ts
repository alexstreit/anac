import './ui/next/next.css';
import { Session } from './ui/session';

document.body.classList.add('nx-theme');
const app = document.getElementById('app')!;
const session = new Session(app);
void session.showTitle();
