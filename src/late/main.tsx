// The public delivery check (#2160): its own page, as the invoice check is, with no sign-in, no store, no backend and no error reports.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './late.css';
import { Late } from './Late';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Late />
  </StrictMode>,
);
