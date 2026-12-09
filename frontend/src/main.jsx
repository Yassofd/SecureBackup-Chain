import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { ThemeProvider } from './context/ThemeContext';
import { HeroUIProvider } from '@heroui/react';
import { Toaster } from './components/ui/toaster';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <HeroUIProvider>
        <App />
        <Toaster />
      </HeroUIProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
