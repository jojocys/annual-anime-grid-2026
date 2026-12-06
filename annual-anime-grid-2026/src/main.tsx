import { StrictMode, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ApiProvider } from './data/ApiContext';
import { createApi } from './data';
import { ToastProvider } from './components/Toasts';
import './styles.css';

function Root() {
  const api = useMemo(() => createApi(), []);
  return (
    <ApiProvider api={api}>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ApiProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
