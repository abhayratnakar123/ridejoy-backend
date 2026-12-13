import 'dotenv/config';
import { Queue } from 'bullmq';
async function main() {
  const url = process.env.REDIS_URL!;
  const boundaries = new Queue('sync-nps-boundaries', { connection: { url } });
  await boundaries.add('full-sync', {});
  console.log('enqueued boundaries');
  await boundaries.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
