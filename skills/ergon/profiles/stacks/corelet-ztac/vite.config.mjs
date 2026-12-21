import { defineConfig } from '/tmp/ztac-scratch/fixed/images/corelet-ztac-ui/node_modules/vite/dist/node/index.js'
import react from '/tmp/ztac-scratch/fixed/images/corelet-ztac-ui/node_modules/@vitejs/plugin-react-swc/index.js'
export default defineConfig({
  root: '/tmp/ztac-scratch/harness',
  cacheDir: '/tmp/ztac-scratch/vcache',
  plugins: [react()],
  resolve: { alias: { 'shell/CoreletUi': '/tmp/ztac-scratch/harness/shellStub.tsx' } },
  server: { port: 5199, strictPort: true, fs: { strict: false }, host: '127.0.0.1' },
})
