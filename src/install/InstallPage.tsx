import { useLayoutEffect, useState } from 'react'
import { browserNotificationEnvironment } from '../notifications/environment'
import './install.css'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
}

export function InstallPage() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null)
  const [installed, setInstalled] = useState(false)
  const { ios } = browserNotificationEnvironment.platform()
  const android = /Android/i.test(navigator.userAgent)

  useLayoutEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPrompt(event as InstallPrompt)
    }
    const onInstalled = () => {
      setInstalled(true)
      setPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  async function install() {
    if (!prompt) return
    setPrompt(null)
    // A browser prompt is single-use. The menu instructions remain available if it is dismissed.
    try { await prompt.prompt() } catch { /* the browser can withdraw the prompt */ }
  }

  return (
    <main className="phone-install">
      <article>
        <img src={`${import.meta.env.BASE_URL}icons/argus-192.png`} width="76" height="76" alt="" />
        <h1>{installed ? 'ARGUS is installed' : 'Install ARGUS'}</h1>
        {installed ? <p role="status">Tap the ARGUS shield on your Home Screen to open Supply.</p> : <>
          <p>Add the supply counter to your Home Screen.</p>
          {prompt && <button className="primary-button" type="button" onClick={() => void install()}>Install ARGUS</button>}
          {!android && <section>
            <h2>iPhone · Safari</h2>
            <ol>
              <li>In Safari, tap <strong>Share</strong>. Some layouts put it under <strong>More</strong>.</li>
              <li>Choose <strong>Add to Home Screen</strong>. Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
            </ol>
          </section>}
          {!ios && <section>
            <h2>Android · Chrome</h2>
            <ol>
              <li>In Chrome, tap the three-dot menu <strong>⋮</strong>.</li>
              <li>Choose <strong>Install and create shortcut</strong> or <strong>Add to Home screen</strong>, then <strong>Install</strong>. Some versions show <strong>Install app</strong> directly.</li>
            </ol>
          </section>}
          <p className="install-browser-tip">Opened this link inside GitHub? Use its menu to open it in {ios ? 'Safari' : android ? 'Chrome' : 'your phone’s browser'}.</p>
        </>}
        <a href={import.meta.env.BASE_URL}>Continue to ARGUS</a>
      </article>
    </main>
  )
}
