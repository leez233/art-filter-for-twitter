import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/style.css';
import { OptionsApp } from '@/ui/OptionsApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <OptionsApp />
    </StrictMode>,
  );
}
