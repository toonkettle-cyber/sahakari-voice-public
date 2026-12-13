import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Office from './Office.jsx';
import '../styles.css';
import './office.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Office />
  </StrictMode>,
);
