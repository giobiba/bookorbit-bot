#!/usr/bin/env node
// One entry point for the throwaway dev BookOrbit, so the compose project name and file are
// always right. Works the same in PowerShell, cmd and bash.
//
//   node dev/devenv.mjs up      start BookOrbit, Postgres and Mailpit
//   node dev/devenv.mjs seed    add ebooks, test users, bot API keys, Mailpit mail settings
//   node dev/devenv.mjs reset   wipe everything (DB, books, app data) and start fresh + seed
//   node dev/devenv.mjs down    stop it, keeping the data
//   node dev/devenv.mjs wipe    stop it and delete its data
//   node dev/devenv.mjs logs    follow the BookOrbit logs
//   node dev/devenv.mjs status  show the dev containers

import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEV_DIR = dirname(fileURLToPath(import.meta.url));
// Hard-coded on purpose. The real server runs as compose project "bookorbit"; never that.
const PROJECT = 'bookorbit-dev';
const REAL_PROJECT = 'bookorbit';

if (PROJECT === REAL_PROJECT) throw new Error('Refusing to run: dev project name equals the real one');

// The seeder's image. It is only needed while seeding, so it is downloaded on demand and deleted
// again afterwards (about 170 MB). Keep in sync with the `seed` service in compose.yml.
const SEED_IMAGE = 'node:22-alpine';

function docker(args, { exitOnFail = true, quiet = false } = {}) {
  const res = spawnSync('docker', args, { stdio: quiet ? 'ignore' : 'inherit', cwd: DEV_DIR });
  if (res.error) {
    console.error(`Could not run docker: ${res.error.message}`);
    process.exit(1);
  }
  if (res.status !== 0 && exitOnFail) process.exit(res.status ?? 1);
  return res.status ?? 1;
}

function compose(...args) {
  return docker(['compose', '-p', PROJECT, '-f', join(DEV_DIR, 'compose.yml'), ...args]);
}

function prepareHostFolders() {
  mkdirSync(join(DEV_DIR, '.cache', 'ebooks'), { recursive: true });
  mkdirSync(join(DEV_DIR, '.state'), { recursive: true });
}

const commands = {
  up() {
    prepareHostFolders();
    compose('up', '-d', 'postgres', 'mailpit', 'app');
    console.log('\nBookOrbit (dev): http://localhost:3100   Mailpit: http://localhost:8025');
    console.log('First time? Run `npm run dev:seed` next.');
  },
  seed() {
    prepareHostFolders();
    const status = docker(['compose', '-p', PROJECT, '-f', join(DEV_DIR, 'compose.yml'), '--profile', 'seed', 'run', '--rm', 'seed'], {
      exitOnFail: false,
    });
    // Free the space again, whether or not the seed worked. Docker refuses if a container still uses it.
    if (docker(['image', 'rm', SEED_IMAGE], { exitOnFail: false, quiet: true }) === 0) {
      console.log(`Removed the ${SEED_IMAGE} seed image (it is downloaded again on the next seed).`);
    }
    if (status !== 0) process.exit(status);
  },
  down() {
    compose('--profile', 'seed', 'down');
  },
  wipe() {
    // `-v` removes only the named volumes of the bookorbit-dev project.
    compose('--profile', 'seed', 'down', '-v', '--remove-orphans');
    rmSync(join(DEV_DIR, '.state'), { recursive: true, force: true });
    console.log('Dev data wiped. Downloaded ebooks are kept in dev/.cache to save re-downloading.');
  },
  reset() {
    commands.wipe();
    commands.up();
    commands.seed();
  },
  logs() {
    compose('logs', '-f', '--tail', '100', 'app');
  },
  status() {
    compose('--profile', 'seed', 'ps', '-a');
  },
};

const name = process.argv[2];
if (!commands[name]) {
  console.error(`Usage: node dev/devenv.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
commands[name]();
