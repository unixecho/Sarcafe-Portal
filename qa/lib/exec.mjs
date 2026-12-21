import { spawn, spawnSync } from 'node:child_process'

// Windows (the owner's PC): npm/npx are .cmd files, which only start through a shell, and a process tree is ended with taskkill.
// Elsewhere (GitHub Actions, macOS) nothing changes. Before 2026-12-20 the suite stopped at once on Windows with "spawn npm ENOENT".
const WIN = process.platform === 'win32'
const quote = (a) => (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${String(a).replace(/"/g, '\\"')}"`)
const spawnArgs = (cmd, args) => (WIN ? [[cmd, ...args].map(quote).join(' '), [], { shell: true }] : [cmd, args, {}])

/** Runs a command with a time limit. Resolves { code, output, ms } (output = the last 6000 characters of stdout+stderr). */
export function run(cmd, args, { cwd, env, timeout = 600_000, onLine } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const [c, a, extra] = spawnArgs(cmd, args)
    const child = spawn(c, a, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], ...extra })
    let output = ''
    const take = (chunk) => {
      const s = chunk.toString()
      output = (output + s).slice(-6000)
      if (onLine) s.split('\n').filter(Boolean).forEach(onLine)
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    const timer = setTimeout(() => { output += `\n[qa] killed after ${timeout} ms`; if (WIN) killTree(child.pid); else child.kill('SIGKILL') }, timeout)
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, output, ms: Date.now() - t0 }) })
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: 1, output: String(err), ms: Date.now() - t0 }) })
  })
}

const killTree = (pid) => { try { spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* gone */ } }

/**
 * Starts a long-running process; returns { child, ready: Promise, logs(), stop({ wait }) }. `ready` resolves when `readyRe` is printed.
 * stop({ wait: true }) resolves once the process has exited (so its port is free for a restart: the calendar sweep restarts the app).
 */
export function start(cmd, args, { cwd, env, readyRe, timeout = 120_000 } = {}) {
  // its own process group, so stop() also ends what npx started (next-server)
  const [c, a, extra] = spawnArgs(cmd, args)
  const child = spawn(c, a, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: !WIN, ...extra })
  let exited = false
  const exit = new Promise((resolve) => child.on('exit', () => { exited = true; resolve() }))
  let logs = ''
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`not ready after ${timeout} ms:\n${logs.slice(-2000)}`)), timeout)
    const on = (chunk) => { logs = (logs + chunk.toString()).slice(-20000); if (readyRe?.test(logs)) { clearTimeout(timer); resolve() } }
    child.stdout.on('data', on)
    child.stderr.on('data', on)
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`exited with ${code}:\n${logs.slice(-2000)}`)) })
  })
  ready.catch(() => null) // a process that exits after stop() is not an unhandled rejection
  const stop = async ({ wait = false } = {}) => {
    if (!exited) {
      if (WIN) killTree(child.pid)
      else { try { process.kill(-child.pid, 'SIGTERM') } catch { try { child.kill('SIGTERM') } catch { /* gone */ } } }
    }
    if (wait && !exited) {
      const hard = setTimeout(() => { if (WIN) killTree(child.pid); else { try { process.kill(-child.pid, 'SIGKILL') } catch { /* gone */ } } }, 10_000)
      await Promise.race([exit, new Promise((r) => setTimeout(r, 15_000))])
      clearTimeout(hard)
    }
  }
  return { child, ready, logs: () => logs, stop }
}
