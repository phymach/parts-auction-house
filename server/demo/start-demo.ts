/**
 * Starts every demo node as its own process, each with its own database, on localhost.
 *
 *   npm run demo            keep data from the last run
 *   npm run demo -- --reset start from the sample data again
 *
 * Open http://127.0.0.1:4101 (台南 Fab 18), :4105 (新竹 Fab 12, same database as 4101),
 * :4102 (台中/高雄), :4103 (亞利桑那), :4104 (熊本). Build the frontend first (npm run build in the repo root).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { generateKeyPair } from '../src/federation/signing';
import { DEMO_NODES, demoConfig } from './demo-org';

const here = dirname(fileURLToPath(import.meta.url));
const runDir = join(here, '.run');
const { values } = parseArgs({ options: { reset: { type: 'boolean' } } });

if (values.reset) rmSync(join(runDir, 'data'), { recursive: true, force: true });
mkdirSync(join(runDir, 'keys'), { recursive: true });

const publicKeys: Record<string, string> = {};
const privateKeys: Record<string, string> = {};
for (const n of DEMO_NODES) {
  const priv = join(runDir, 'keys', `${n.nodeId}.key.pem`);
  const pub = join(runDir, 'keys', `${n.nodeId}.pub.pem`);
  if (!existsSync(priv)) {
    const kp = generateKeyPair();
    writeFileSync(priv, kp.privateKey, { mode: 0o600 });
    writeFileSync(pub, kp.publicKey);
  }
  privateKeys[n.nodeId] = readFileSync(priv, 'utf8');
  publicKeys[n.nodeId] = readFileSync(pub, 'utf8');
}

const staticDir = resolve(here, '../../dist/parts-auction-house/browser');
if (!existsSync(join(staticDir, 'index.html'))) {
  console.warn(
    'Frontend not built yet: run "npm run build" in the repo root to get the web pages. The APIs work without it.',
  );
}

const colors = [36, 33, 35, 32, 34];
for (const [i, n] of DEMO_NODES.entries()) {
  const config = demoConfig(n, {
    databaseFile: join(runDir, 'data', `${n.database}.sqlite`),
    privateKey: privateKeys[n.nodeId],
    publicKeys,
    urlOf: (o) => `http://127.0.0.1:${o.port}`,
    staticDir,
  });
  const file = join(runDir, `${n.nodeId}.json`);
  writeFileSync(file, JSON.stringify(config, null, 2));

  const child = spawn(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      '--import',
      'tsx',
      join(here, '../src/main.ts'),
      '--config',
      file,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const tag = `\x1b[${colors[i % colors.length]}m[${n.nodeId}:${n.port}]\x1b[0m `;
  const pipe = (stream: NodeJS.ReadableStream) => {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        try {
          const j = JSON.parse(line) as {
            msg?: string;
            level?: number;
            req?: { method: string; url: string };
          };
          if (j.req || !j.msg || j.msg === 'request completed') continue;
          console.log(tag + j.msg);
        } catch {
          console.log(tag + line);
        }
      }
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);
  child.on('exit', (code) => console.log(`${tag}exited with ${code}`));
  process.on('exit', () => child.kill());
}

console.log('\nDemo nodes:');
for (const n of DEMO_NODES)
  console.log(
    `  http://127.0.0.1:${n.port}  ${n.nodeId.padEnd(5)} database ${n.database.padEnd(10)} ${n.fabIds.join(', ')}`,
  );
console.log('Ctrl+C to stop.\n');
process.on('SIGINT', () => process.exit(0));
