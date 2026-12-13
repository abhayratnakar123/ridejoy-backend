import * as fs from 'fs';
import { ParkImportService } from '../src/admin/parks/park-import.service';
// template() touches neither the repository nor the audit log.
const svc = new ParkImportService(undefined as never, undefined as never);
const t = svc.template();
const out = process.argv[2];
fs.writeFileSync(out, Buffer.from(t.base64, 'base64'));
console.log('wrote', out, fs.statSync(out).size, 'bytes');
