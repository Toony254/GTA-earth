import './style.css';
import { Game } from './Game';
import { gameText } from './gameText';
import { loadDemo } from './world/OfflineDistrict';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

async function start(): Promise<void> {
  const query = new URLSearchParams(location.search);
  await new Game(canvas, hudRoot).start(query.get('district') === 'offline' ? await loadDemo() : undefined);
}

start().catch((err) => {
  console.error('Failed to start GTA: EARTH:', err);
  const alert = document.createElement('p');
  alert.setAttribute('role', 'alert');
  alert.className = 'startup-error';
  alert.textContent = gameText('initError');
  hudRoot.replaceChildren(alert);
});
