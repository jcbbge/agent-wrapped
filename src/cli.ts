#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { makeServer } from './server.js';
import { FIXTURES } from './render.js';

try {
  const {values} = parseArgs({options: {
    demo: {type: 'boolean'}, root: {type: 'string', multiple: true}, context: {type: 'string', default: 'this-machine'},
    host: {type: 'string', default: '127.0.0.1'}, port: {type: 'string', default: process.env.PORT ?? '8765'},
    'allow-host': {type: 'string', multiple: true}, help: {type: 'boolean', short: 'h'}
  }});
  if (values.help) {
    console.log('Agent Wrapped — local conversation zine\n\nagent-wrapped --demo\nagent-wrapped --root "selected exports" [--root "another folder"]\n\n--context laptop|WSL|container|VPS  Coverage label only; never connects\n--port 8765  --host 127.0.0.1\n--allow-host exact.hostname  Fixture-only development portal\n\nNo scan at launch. Discovery and selected-source reading need separate browser approval.');
  } else {
    if (!!values.demo === !!values.root?.length) throw Error('Choose --demo OR one or more explicit --root folders. No default scan.');
    const port = Number(values.port);
    if (!/^\d+$/.test(values.port!) || !Number.isInteger(port) || port < 0 || port > 65535) throw Error('Port must be 0–65535');
    const server = makeServer(values.demo ? [fileURLToPath(FIXTURES)] : values.root!, values.context, values['allow-host']);
    server.on('error', () => { console.error('Could not start the local server. Check the address/port; try --port 8766.'); process.exitCode = 1; });
    server.listen(port, values.host, () => {
      const address = server.address();
      if (!address || typeof address === 'string') return;
      console.log(`Agent Wrapped: http://${values.host === '::1' ? '[::1]' : values.host}:${address.port} — open in your local browser. Ctrl+C to stop.`);
      console.log('No folders listed yet. Discovery and source reading each need separate browser approval.');
    });
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.close());
  }
} catch (error) { console.error(error instanceof Error ? error.message : 'Invalid arguments'); process.exitCode = 1; }
