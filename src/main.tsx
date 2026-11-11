import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/outfit/index.css'
import '@fontsource-variable/fraunces/index.css'
import '@fontsource/noto-sans-devanagari/400.css'
import '@fontsource/noto-sans-tamil/400.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
