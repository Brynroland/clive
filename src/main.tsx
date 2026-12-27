import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PlayoutOutputMode, PlayoutOutputView } from './components/PlayoutOutputView';
import { restoreMissingSessionEntries } from './utils/sessionRecovery';
import './index.css';

const params = new URLSearchParams(window.location.search);
const rawOutput = params.get('output');
const outputMode: PlayoutOutputMode | null =
  rawOutput === 'pgm' || rawOutput === 'projector' || rawOutput === 'overlays' || rawOutput === 'clean'
    ? rawOutput
    : null;

async function bootstrap() {
  if (!outputMode) {
    try {
      const restored = await restoreMissingSessionEntries();
      if (restored > 0) {
        console.info(`Recovered ${restored} missing session setting(s) from the last autosave.`);
      }
    } catch (error) {
      console.error('Could not restore the last session autosave.', error);
    }
  }

  createRoot(document.getElementById('root')!).render(
    outputMode ? <PlayoutOutputView mode={outputMode} /> : <App />
  );
}

void bootstrap();
