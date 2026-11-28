import { spawn } from 'node:child_process';

const env = { ...process.env, ALLOW_LOCAL_STORE: process.env.ALLOW_LOCAL_STORE ?? '1' };
const commands = [
  ['--env-file-if-exists=.env', 'server/index.mjs'],
  ['--env-file-if-exists=.env', 'node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', 'localhost'],
];
const children = commands.map((args) => spawn(process.execPath, args, { stdio: 'inherit', env }));
let exiting = false;
function stop(code) {
  if (exiting) return;
  exiting = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
for (const child of children) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
