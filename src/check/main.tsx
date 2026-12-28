// The public invoice check (#1621): its own page, with no sign-in, no store, no backend and no error reports.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './check.css';
import { Check } from './Check';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Check />
  </StrictMode>,
);
