// Drive a real headless Brave over the DevTools protocol.
//
// Extracted from shot.mjs so the screenshot tool and the assertion runner
// share one implementation. Node's global WebSocket means no dependencies.

import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const BRAVE = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const PORT = 9333;
const PROFILE = '/tmp/parchant-shot-profile';

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function debuggerUrl() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      const info = await response.json();
      if (info.webSocketDebuggerUrl) return info.webSocketDebuggerUrl;
    } catch {
      // not listening yet
    }
    await wait(150);
  }
  throw new Error('DevTools endpoint never came up');
}

class Client {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = [];

    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
        return;
      }
      for (const listener of this.listeners) listener(message);
    });
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.socket.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  once(predicate) {
    return new Promise((resolve) => {
      const listener = (message) => {
        if (!predicate(message)) return;
        this.listeners = this.listeners.filter((entry) => entry !== listener);
        resolve(message);
      };
      this.listeners.push(listener);
    });
  }
}

// One browser, many page visits. The multi-page suite visits ~21 routes per
// viewport width; spawning Brave per route would dominate the runtime, so the
// suite spawns once per width and navigates. withPage stays as a wrapper so
// shot.mjs keeps working unchanged.
export async function withBrowser(fn) {
  // A run killed part-way leaves lock files behind in the profile, and every
  // later launch then fails with the thoroughly unhelpful CDP error "Failed to
  // open a new tab" - the suite gets through one viewport width and dies on
  // the second. Starting from an empty profile every time costs nothing (it is
  // scratch state, and it had grown to 121 MB) and makes that unfixable-looking
  // failure impossible.
  // Retried, because the previous width's browser has exited but its helper
  // processes can still be writing into the profile, and the delete then
  // fails with ENOTEMPTY - about one run in three.
  rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

  const browser = spawn(BRAVE, [
    '--headless',
    '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    '--no-first-run',
    `--user-data-dir=${PROFILE}`,
    'about:blank',
  ], { stdio: 'ignore' });

  let socket;
  try {
    socket = new WebSocket(await debuggerUrl());
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve);
      socket.addEventListener('error', reject);
    });

    const client = new Client(socket);
    const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
    await client.send('Page.enable', {}, sessionId);

    const visit = async (url, options, pageFn) => {
      const { width = 390, height = 844, mobile = true, settle = 600, reducedMotion = false, theme = 'light' } = options ?? {};

      // The dark theme is a stored choice, read by the page's head script
      // before anything paints. Stored here before the page's own scripts
      // run, the way a returning visitor would arrive. The first-frame probe
      // records what the first paint saw, which is the no-flash promise.
      // Light clears the key, since the profile outlives a visit.
      const { identifier: themeScript } = await client.send('Page.addScriptToEvaluateOnNewDocument', {
        source: theme === 'dark'
          ? `try { localStorage.setItem('parchant-theme', 'dark'); } catch {}
             requestAnimationFrame(() => { window.__firstFrameTheme = document.documentElement.dataset.theme ?? null; });`
          : `try { localStorage.removeItem('parchant-theme'); } catch {}`,
      }, sessionId);

      await client.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 2, mobile,
      }, sessionId);
      // Emulated, not inherited from the OS, so the reduced-motion checks are
      // deterministic on any machine.
      await client.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : '' }],
      }, sessionId);

      const loaded = client.once((message) => message.method === 'Page.loadEventFired');
      await client.send('Page.navigate', { url }, sessionId);
      await loaded;
      await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: themeScript }, sessionId);
      await wait(settle);

      const evaluate = async (expression) => {
        const { result, exceptionDetails } = await client.send('Runtime.evaluate', {
          expression: `(() => { return (${expression}); })()`,
          returnByValue: true,
          awaitPromise: true,
        }, sessionId);
        if (exceptionDetails) throw new Error(exceptionDetails.text ?? 'evaluate threw');
        return result.value;
      };

      const screenshot = async () => {
        const { data } = await client.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        return Buffer.from(data, 'base64');
      };

      // Raw DevTools access for the checks that need real input - a key the
      // page did not synthesise, a touch drag - rather than events built by
      // the page's own script, which would only test the handlers.
      const cdp = (method, params = {}) => client.send(method, params, sessionId);

      return pageFn(evaluate, screenshot, cdp);
    };

    return await fn(visit);
  } finally {
    // The CDP WebSocket is a lingering handle of its own: closing the browser
    // process does not close our end of the socket.
    socket?.close();
    // Wait for the process to actually exit, not just for the kill signal to
    // be sent: a second launch would race this one for the shared
    // --user-data-dir lock. Timeout is a fallback if 'exit' never fires.
    const exited = new Promise((resolve) => browser.once('exit', resolve));
    browser.kill();
    await Promise.race([exited, wait(2000)]);
  }
}

export function withPage(url, options, fn) {
  return withBrowser((visit) => visit(url, options, fn));
}
