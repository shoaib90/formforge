import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { builderStore } from './store';
import { examples } from './examples';
import './styles.css';

builderStore.getState().load(examples['Loan application']);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
