const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function run(cmd) {
  const result = spawnSync(cmd, { shell: true, stdio: 'pipe', encoding: 'utf8' });
  return { out: result.stdout + result.stderr, status: result.status ?? 1 };
}

const { out, status } = run('npx prisma migrate deploy');
process.stdout.write(out);

if (status === 0) process.exit(0);

if (!out.includes('P3005')) process.exit(status);

console.log('\nDetected P3005: database has schema but no migration history. Baselining...\n');

const migrationsDir = path.join(__dirname, '..', 'prisma', 'migrations');
const migrations = fs
  .readdirSync(migrationsDir)
  .filter((name) => {
    const full = path.join(migrationsDir, name);
    return (
      fs.statSync(full).isDirectory() &&
      fs.existsSync(path.join(full, 'migration.sql'))
    );
  })
  .sort();

for (const migration of migrations) {
  console.log(`  Marking as applied: ${migration}`);
  const r = run(`npx prisma migrate resolve --applied "${migration}"`);
  if (r.status !== 0) {
    console.error(`Failed to resolve ${migration}:\n${r.out}`);
    process.exit(1);
  }
}

console.log('\nBaseline complete. Running migrate deploy...\n');
const final = run('npx prisma migrate deploy');
process.stdout.write(final.out);
process.exit(final.status);
