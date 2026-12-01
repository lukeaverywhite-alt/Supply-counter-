import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { InstallPage } from './install/InstallPage'
import { browserNotificationEnvironment } from './notifications/environment'
import { installNotificationRouter } from './notifications/routing'
import './styles.css'

// Before the unit gate renders, so a notification click on a locked app is routed after unlock.
installNotificationRouter()

const showInstallPage = new URLSearchParams(location.search).get('install') === '1'
  && !browserNotificationEnvironment.platform().standalone

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {showInstallPage ? <InstallPage /> : <App />}
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`))
}
