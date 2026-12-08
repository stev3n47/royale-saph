import './style.css'

// Placeholder: prints the asset manifest so it can be verified in the browser.
// Real game code is built on top of /assets/manifest.json.
const app = document.querySelector<HTMLDivElement>('#app')!

fetch('/assets/manifest.json')
  .then((r) => r.json())
  .then((m) => {
    const rows = Object.entries(m.categories as Record<string, unknown[]>)
      .map(([k, v]) => `<tr><td>${k}</td><td>${v.length}</td></tr>`)
      .join('')
    app.innerHTML = `<h1>royale-saph</h1><p>Asset pipeline ready — manifest.json loaded</p>
      <table>${rows}</table>
      <p><small>generated ${m.generated}</small></p>`
  })
  .catch((e) => {
    app.innerHTML = `<h1>royale-saph</h1><p>manifest.json failed to load: ${e}</p>`
  })
