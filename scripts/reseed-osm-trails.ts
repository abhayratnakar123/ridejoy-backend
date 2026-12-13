import 'dotenv/config';
import { Queue } from 'bullmq';
async function main() {
  const url = process.env.REDIS_URL!;
  const q = new Queue('sync-osm-trails', { connection: { url } });
  await q.add('full-sync', {});
  console.log('enqueued osm trails');
  await q.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
