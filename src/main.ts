import { Session } from './ui/session';

const app = document.getElementById('app')!;
const session = new Session(app);
void session.showTitle();
