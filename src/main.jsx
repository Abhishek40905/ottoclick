import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { SiteContentProvider } from './lib/SiteContentProvider.jsx'

const container = document.getElementById('root')
const app = (
  <StrictMode>
    <SiteContentProvider>
      <App path={window.location.pathname} />
    </SiteContentProvider>
  </StrictMode>
)

if (container.firstElementChild) {
  hydrateRoot(container, app)
} else {
  createRoot(container).render(app)
}
