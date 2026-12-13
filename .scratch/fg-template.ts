import * as fs from 'fs';
import { FairgroundImportService } from '../src/admin/fairgrounds/fairground-import.service';
const t = new FairgroundImportService(undefined as never, undefined as never, undefined as never, undefined as never).template();
fs.writeFileSync(process.argv[2], Buffer.from(t.base64, 'base64'));
console.log('wrote', process.argv[2]);
