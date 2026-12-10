import { spawn } from 'node:child_process';

const MAX_LINE_BUFFER = 8 * 1024 * 1024;
const MAX_STDERR = 64 * 1024;

export class StdioTransport {
  constructor({ command, args = [], cwd, env, onMessage, onEvent, onStderr } = {}) {
    this.command = command;
    this.args = args;
    this.cwd = cwd;
    this.env = env;
    this.onMessage = onMessage || (() => {});
    this.onEvent = onEvent || (() => {});
    this.onStderr = onStderr || (() => {});
    this.child = null;
    this.buffer = Buffer.alloc(0);
    this.stderr = '';
    this.exitInfo = null;
    this.exitPromise = null;
    this.resolveExit = null;
    this.startedAt = 0;
    this.stats = { bytesIn: 0, bytesOut: 0, lines: 0, invalidLines: 0, stderrBytes: 0, pid: null };
    this.closed = false;
  }

  start() {
    this.startedAt = Date.now();
    const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(this.command);
    this.child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: this.env,
      shell: useShell,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.stats.pid = this.child.pid ?? null;
    this.exitPromise = new Promise((resolve) => {
      this.resolveExit = resolve;
    });

    this.child.on('error', (error) => {
      this.onEvent({ type: 'spawn-error', message: error.message, code: error.code });
    });

    this.child.stdout.on('data', (chunk) => this.consumeStdout(chunk));
    this.child.stderr.on('data', (chunk) => this.consumeStderr(chunk));

    this.child.on('exit', (code, signal) => {
      this.exitInfo = { code, signal, at: Date.now(), uptimeMs: Date.now() - this.startedAt };
      this.flushRemainingBuffer();
      this.onEvent({ type: 'exit', ...this.exitInfo });
      if (this.resolveExit) {
        this.resolveExit(this.exitInfo);
        this.resolveExit = null;
      }
    });

    return this;
  }

  consumeStdout(chunk) {
    this.stats.bytesIn += chunk.length;
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    if (this.buffer.length > MAX_LINE_BUFFER) {
      this.stats.invalidLines += 1;
      this.onEvent({ type: 'line-buffer-overflow', bytes: this.buffer.length });
      this.buffer = Buffer.alloc(0);
      return;
    }

    let newline = this.buffer.indexOf(0x0a);
    while (newline !== -1) {
      const raw = this.buffer.subarray(0, newline).toString('utf8').replace(/\r$/, '');
      this.buffer = this.buffer.subarray(newline + 1);
      if (raw.trim().length > 0) this.handleLine(raw);
      newline = this.buffer.indexOf(0x0a);
    }
  }

  flushRemainingBuffer() {
    if (this.buffer.length === 0) return;
    const raw = this.buffer.toString('utf8').trim();
    this.buffer = Buffer.alloc(0);
    if (raw) this.handleLine(raw);
  }

  handleLine(raw) {
    this.stats.lines += 1;
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      this.stats.invalidLines += 1;
      this.onEvent({ type: 'invalid-json-line', line: raw.slice(0, 1000), message: error.message });
      return;
    }
    try {
      this.onMessage(message);
    } catch (error) {
      this.onEvent({ type: 'message-handler-error', message: error.message });
    }
  }

  consumeStderr(chunk) {
    this.stats.stderrBytes += chunk.length;
    const text = chunk.toString('utf8');
    if (this.stderr.length < MAX_STDERR) {
      this.stderr += text.slice(0, MAX_STDERR - this.stderr.length);
    }
    this.onStderr(text);
  }

  send(message) {
    if (this.closed) throw new Error('Transport is closed');
    if (!this.child || !this.child.stdin || this.child.stdin.destroyed) {
      throw new Error('stdin is not writable');
    }
    const line = `${JSON.stringify(message)}\n`;
    this.stats.bytesOut += Buffer.byteLength(line);
    return new Promise((resolve, reject) => {
      this.child.stdin.write(line, 'utf8', (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  sendRaw(line) {
    if (!this.child || !this.child.stdin || this.child.stdin.destroyed) throw new Error('stdin is not writable');
    this.stats.bytesOut += Buffer.byteLength(line);
    return new Promise((resolve, reject) => {
      this.child.stdin.write(line, 'utf8', (error) => (error ? reject(error) : resolve()));
    });
  }

  isAlive() {
    return Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  waitForExit(ms) {
    if (!this.exitPromise) return Promise.resolve(null);
    if (this.exitInfo) return Promise.resolve(this.exitInfo);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), ms);
      this.exitPromise.then((info) => {
        clearTimeout(timer);
        resolve(info);
      });
    });
  }

  async close({ graceMs = 3000 } = {}) {
    const startedAt = Date.now();
    if (this.closed) return { exitInfo: this.exitInfo, graceful: Boolean(this.exitInfo), killed: false, durationMs: Date.now() - startedAt };
    this.closed = true;
    if (!this.child) return { exitInfo: null, graceful: true, killed: false, durationMs: 0 };

    try {
      if (this.child.stdin && !this.child.stdin.destroyed) this.child.stdin.end();
    } catch {
      // stdin may already be gone
    }

    const exited = await this.waitForExit(graceMs);
    if (exited) return { exitInfo: exited, graceful: true, killed: false, durationMs: Date.now() - startedAt };

    await this.killTree();
    const afterKill = await this.waitForExit(2000);
    return {
      exitInfo: afterKill || this.exitInfo,
      graceful: false,
      killed: true,
      durationMs: Date.now() - startedAt,
    };
  }

  async killTree() {
    const pid = this.child?.pid;
    if (!pid) return;
    if (process.platform === 'win32') {
      await new Promise((resolve) => {
        const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.on('exit', () => resolve());
        killer.on('error', () => resolve());
      });
      return;
    }
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
  }
}
