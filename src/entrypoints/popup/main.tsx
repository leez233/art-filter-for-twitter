import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/style.css';
import { PopupApp } from '@/ui/PopupApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PopupApp />
    </StrictMode>,
  );
}
