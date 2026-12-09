const net = require('net');
const { spawn } = require('child_process');
const path = require('path');

function isListening(port, host) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (busy) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(200);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function canBind(port, host) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', () => resolve(false))
      .once('listening', () => {
        tester.close(() => resolve(true));
      });
    if (host) tester.listen(port, host);
    else tester.listen(port);
  });
}

async function isPortFree(port) {
  if (await isListening(port, '127.0.0.1')) return false;
  if (await isListening(port, '::1')) return false;
  if (!(await canBind(port, '127.0.0.1'))) return false;
  return true;
}

async function findFreePort(startPort) {
  let port = startPort;
  while (port < startPort + 50) {
    if (await isPortFree(port)) return port;
    port += 1;
  }
  return startPort;
}

function resolveBin(name) {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  return path.join(__dirname, '..', 'node_modules', '.bin', `${name}${ext}`);
}

async function main() {
  const apiPort = await findFreePort(Number(process.env.PORT) || 3847);
  const vitePort = await findFreePort(Number(process.env.VITE_PORT) || 5173);

  console.log(`[Worktree Launcher] API port: ${apiPort}, UI port: ${vitePort}`);

  const env = {
    ...process.env,
    PORT: String(apiPort),
    VITE_PORT: String(vitePort),
  };

  const viteProc = spawn(resolveBin('vite'), [], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env,
  });

  const electronProc = spawn(resolveBin('electron'), ['.', '--dev'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env,
  });

  const shutdown = (code = 0) => {
    try {
      viteProc.kill();
    } catch {}
    try {
      electronProc.kill();
    } catch {}
    process.exit(code);
  };

  electronProc.on('exit', (code) => shutdown(code || 0));
  viteProc.on('exit', (code) => {
    if (code && code !== 0) shutdown(code);
  });
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
