import { createRoot } from 'react-dom/client'
import { createTheme, ThemeProvider } from '@mui/material'
import GrafanaDashboardPage from '/tmp/ztac-scratch/fixed/images/corelet-ztac-ui/src/pages/GrafanaDashboardPage'
const q = new URLSearchParams(location.search)
const theme = q.get('newui') === '1' ? { ...createTheme(), coreletUi: { newUi: true } } : createTheme()
;(window as any).toasts = []
const showError = (m: string) => { (window as any).toasts.push(m); const d = document.createElement('div'); d.setAttribute('data-testid','toast'); d.textContent = m; document.body.appendChild(d) }
createRoot(document.getElementById('root')!).render(
  <ThemeProvider theme={theme}><div style={{height:400}}><GrafanaDashboardPage dashboardUid="cnsztac-overview" showError={showError} /></div></ThemeProvider>)
