import 'dotenv/config';
import { DataSource } from 'typeorm';
import dataSource from '../ormconfig';
import { Role } from '../src/users/entities/role.entity';

const ROLES = [
  { name: 'traveler', description: 'User can book rides and travel' },
  { name: 'host', description: 'User can host rides and offer accommodations' },
  { name: 'both', description: 'User can both travel and host' },
  { name: 'co-host', description: 'User can manage listings as a co-host with limited permissions' },
  { name: 'admin', description: 'Platform administrator' },
];

async function seed(ds: DataSource) {
  const repo = ds.getRepository(Role);
  for (const r of ROLES) {
    const existing = await repo.findOne({ where: { name: r.name } });
    if (existing) {
      console.log(`Role "${r.name}" already exists; skipping`);
    } else {
      await repo.save(repo.create(r));
      console.log(`Role "${r.name}" created`);
    }
  }
}

(async () => {
  const ds = await dataSource.initialize();
  try {
    await seed(ds);
  } finally {
    await ds.destroy();
  }
})().then(
  () => process.exit(0),
  (err) => { console.error(err); process.exit(1); },
);
