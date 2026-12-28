import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { carried } from '../../../shared/domain/environment.ts';
import { fault } from '../../../shared/domain/fault.ts';
import { lineReader } from '../../domain/lines.ts';
import type { Line, Over, Wire } from '../../ports/wire.ts';

/** Above the longest line of a page's text or of a piece of a file. */
const MOST = 64 * 1024 * 1024;

// ssh hands the command to the person's login shell, whatever it is, so `sh` does the looking. Over ssh PATH is short.
const USUAL = `sh -c 'c=$(command -v concierge) || for c in "$HOME/.oma/bin/concierge" "$HOME/.local/bin/concierge"; do [ -x "$c" ] && break; done; exec "$c" listen'`;

const OPTIONS = ['BatchMode=yes', 'ConnectTimeout=15', 'ServerAliveInterval=10', 'ServerAliveCountMax=3', 'ControlMaster=no', 'ControlPath=none',
  'ClearAllForwardings=yes', 'ForwardAgent=no', 'ForwardX11=no', 'RemoteCommand=none'];

function lineOver(input: Readable, output: Writable, close: () => void, onEnd: (end: (why: Over) => void) => void): Line {
  let ended: Over | null = null;
  let tell: ((why: Over) => void) | null = null;
  const end = (why: Over) => {
    if (ended) return;
    ended = why;
    tell?.(why);
  };
  output.on('error', () => end({ why: 'the connection broke', code: null }));
  input.on('error', () => end({ why: 'the connection broke', code: null }));
  onEnd(end);
  return {
    send(message) {
      if (!ended && output.writable) output.write(`${JSON.stringify(message)}\n`);
    },
    listen(take, over) {
      tell = over;
      input.setEncoding('utf8').on('data', lineReader(MOST, take));
      if (ended) over(ended);
    },
    close() {
      end({ why: 'closed', code: null });
      close();
    },
  };
}

const socketLine = (socket: Socket): Line => lineOver(socket, socket, () => socket.end(), (end) => {
  socket.on('end', () => end({ why: 'the connection ended', code: null }));
  socket.on('close', () => end({ why: 'the connection ended', code: null }));
});

export type SshOptions = { home: string; env: NodeJS.ProcessEnv; ssh?: string; input?: Readable; output?: Writable };

export function sshWire({ home, env, ssh = 'ssh', input = process.stdin, output = process.stdout }: SshOptions): Wire {
  const local = join(home, 'data', 'local');
  const socket = join(local, 'listen.sock');

  return {
    reach({ ssh: host, command }) {
      const child = spawn(ssh, ['-T', ...OPTIONS.flatMap((option) => ['-o', option]), '--', host, command === null ? USUAL : `${command} listen`], { stdio: ['pipe', 'pipe', 'pipe'], env: carried(env, process.platform === 'linux', ['SSH_AUTH_SOCK']) });
      let complaint = '';
      child.stderr.setEncoding('utf8').on('data', (text: string) => { complaint = (complaint + text).slice(-2000); });
      return lineOver(child.stdout, child.stdin, () => void child.kill(), (end) => {
        // `close` comes once its output has been read to the end.
        child.on('close', (code) => end({ why: complaint.trim().split('\n').pop() || 'the connection ended', code, said: complaint.trim() }));
        child.on('error', (e) => end({ why: e.message, code: null }));
      });
    },

    stdio: () => lineOver(input, output, () => void input.destroy(), (end) => {
      input.on('end', () => end({ why: 'the connection ended', code: null }));
      input.on('close', () => end({ why: 'the connection ended', code: null }));
    }),

    async desk(asker) {
      // A socket's path has a limit, about 100 characters.
      const own = join(local, `listen.${process.pid}`);
      if (Buffer.byteLength(own) > 100) throw fault(`the path ${socket} is too long for a socket: set CONCIERGE_HOME to a shorter one`);
      mkdirSync(local, { recursive: true, mode: 0o700 });
      const open = new Set<Socket>();
      const server = createServer((one) => {
        open.add(one);
        one.on('close', () => open.delete(one)).on('error', () => one.destroy());
        asker(socketLine(one));
      });
      rmSync(own, { force: true });
      await new Promise<void>((done, broke) => { server.once('error', broke); server.listen(own, done); });
      chmodSync(own, 0o600);
      const { ino } = statSync(own);
      // In one step, so that a command finds the old desk or the new one. Closing then removes only its own name.
      renameSync(own, socket);
      const holds = () => statSync(socket, { throwIfNoEntry: false })?.ino === ino;
      return {
        async holds() { return holds(); },
        async close() {
          if (holds()) rmSync(socket, { force: true });
          server.close();
          for (const one of open) one.end();
        },
      };
    },

    call: () => new Promise((done, broke) => {
      const one = connect(socket);
      one.once('connect', () => done(socketLine(one)));
      one.once('error', (e: NodeJS.ErrnoException) => {
        if (['ENOENT', 'ECONNREFUSED'].includes(e.code ?? '')) done(null);
        else broke(e);
      });
    }),
  };
}
