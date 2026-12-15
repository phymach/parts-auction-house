import { parseArgs } from 'node:util';
import { createNode } from './app';
import { loadConfig } from './config';

const { values } = parseArgs({ options: { config: { type: 'string', short: 'c' } } });
if (!values.config) {
  console.error('usage: npm start -- --config path/to/node.json');
  process.exit(2);
}

const config = loadConfig(values.config);
const node = await createNode(config, { logger: true, startSync: true });
await node.app.listen({ port: config.port, host: config.host });
node.app.log.info(
  `node ${config.nodeId} ready, database ${node.auction.databaseId}, fabs ${node.auction
    .fabs()
    .map((f) => f.name)
    .join(', ')}`,
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void node.close().then(() => process.exit(0));
  });
}
