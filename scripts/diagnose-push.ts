import 'dotenv/config';
import axios, { AxiosError } from 'axios';

/**
 * Push-notification diagnostic. Runs on your machine, calls the LIVE backend,
 * and tells you whether pushes are broken because of a missing env var or
 * something else (dead device token, wrong Firebase project, etc.).
 *
 *   npm run diag:push -- <JWT>            # against Railway (default)
 *   BASE_URL=http://localhost:3000 npm run diag:push -- <JWT>   # local
 *
 * The JWT is a normal user access token (log in on the app / via the auth API,
 * copy the access token). The diagnostic endpoints are auth-protected, and the
 * report is for whichever user that token belongs to — so register a device on
 * that same account first if you want a live send test.
 */

const BASE_URL = (
  process.env.BASE_URL ?? 'https://ridejoy-backend.up.railway.app'
).replace(/\/$/, '');
const PREFIX = '/api/v1';
const token = process.env.PUSH_DIAG_TOKEN ?? process.argv[2];

function line() {
  console.log('─'.repeat(60));
}

async function main() {
  if (!token) {
    console.error(
      'Missing JWT. Usage: npm run diag:push -- <access_token>\n' +
        '(or set PUSH_DIAG_TOKEN). Get one by logging in on the app.',
    );
    process.exit(1);
  }

  const http = axios.create({
    baseURL: `${BASE_URL}${PREFIX}`,
    headers: { Authorization: `Bearer ${token}` },
    validateStatus: () => true, // handle all statuses ourselves
    timeout: 15000,
  });

  console.log(`\nDiagnosing push against: ${BASE_URL}${PREFIX}`);
  line();

  // 1) Config state — does the server actually have Firebase credentials?
  const status = await http.get('/devices/push-status');
  if (status.status === 404) {
    console.error(
      '❌ /devices/push-status returned 404.\n' +
        '   The diagnostic endpoints are not deployed on this environment yet.\n' +
        '   Deploy this branch to Railway, then re-run.',
    );
    process.exit(2);
  }
  if (status.status === 401) {
    console.error(
      '❌ 401 Unauthorized — the JWT is invalid or expired. Get a fresh token.',
    );
    process.exit(3);
  }
  if (status.status !== 200) {
    console.error(`❌ push-status failed: HTTP ${status.status}`, status.data);
    process.exit(4);
  }

  const s = status.data as {
    initialized: boolean;
    credentialSource: string;
    projectId: string | null;
    deviceCount: number;
  };
  console.log(
    'Firebase configured :',
    s.initialized ? '✅ yes' : '❌ NO (mock mode)',
  );
  console.log('Credential source   :', s.credentialSource);
  console.log('Firebase project id :', s.projectId ?? '(none)');
  console.log('Your devices        :', s.deviceCount);
  line();

  // 2) Live send test (only meaningful if configured).
  const diag = await http.post('/devices/diagnose', {});
  if (diag.status === 200 || diag.status === 201) {
    const d = diag.data as {
      mode: 'mock' | 'live';
      deviceCount: number;
      successCount?: number;
      failureCount?: number;
      errors?: string[];
    };
    console.log('Send mode           :', d.mode);
    if (d.mode === 'live') {
      console.log('Sent OK             :', d.successCount);
      console.log('Failed              :', d.failureCount);
      if (d.errors?.length)
        console.log('FCM error codes     :', d.errors.join(', '));
    }
    line();
  }

  // 3) Verdict
  console.log('VERDICT:');
  if (!s.initialized) {
    console.log(
      '  🔴 ENV PROBLEM. Firebase is NOT configured on this server, so every\n' +
        '     notification is silently mocked (that is why the test API "works"\n' +
        '     but nothing arrives). Set FIREBASE_SERVICE_ACCOUNT_JSON on Railway\n' +
        '     (the whole service-account JSON, as one value) and redeploy.',
    );
  } else if (s.deviceCount === 0) {
    console.log(
      '  🟡 Firebase IS configured, but this account has 0 registered devices.\n' +
        '     Register a device (POST /devices with the FCM token) then re-run.',
    );
  } else {
    const d = diag.data as { failureCount?: number; errors?: string[] };
    if (d.failureCount && d.failureCount > 0) {
      console.log(
        '  🟠 Firebase is configured and reachable, but the send FAILED:\n' +
          `     ${(d.errors ?? []).join(', ')}\n` +
          '     Usually a stale/invalid device token or a project mismatch —\n' +
          '     NOT an env problem. Re-register the device token and retry.',
      );
    } else {
      console.log(
        '  🟢 Firebase configured and a live push was accepted by FCM.\n' +
          '     If the phone still shows nothing, it is client-side (notification\n' +
          '     permission off, app in a state that suppresses it, or channel setup).',
      );
    }
  }
  console.log('');
}

main().catch((err: unknown) => {
  const ax = err as AxiosError;
  console.error('Diagnostic failed:', ax.message);
  if (ax.code === 'ENOTFOUND' || ax.code === 'ECONNREFUSED') {
    console.error(
      `Could not reach ${BASE_URL} — check the URL / that the server is up.`,
    );
  }
  process.exit(1);
});
