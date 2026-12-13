import 'dotenv/config';
import { Queue } from 'bullmq';
async function main() {
  const url = process.env.REDIS_URL!;
  const places = new Queue('sync-nps-places', { connection: { url } });
  const things = new Queue('sync-nps-things-to-do', { connection: { url } });
  await places.add('full-sync', {});
  await things.add('full-sync', {});
  console.log('enqueued places + things-to-do');
  await places.close();
  await things.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
