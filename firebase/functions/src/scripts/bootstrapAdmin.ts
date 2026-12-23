import * as admin from 'firebase-admin';

/**
 * Trusted First-Administrator Bootstrap Script
 *
 * Usage (run once locally or via secure CI with a Service Account):
 *   set GOOGLE_APPLICATION_CREDENTIALS=path\to\serviceAccount.json
 *   set BOOTSTRAP_ADMIN_EMAIL=admin@yourdomain.com
 *   set BOOTSTRAP_ADMIN_PASSWORD=StrongTempPassword123!
 *   set BOOTSTRAP_ADMIN_NAME=Studio Admin
 *   npm --prefix functions run bootstrap-admin
 *
 * Never expose service account credentials or run this from the browser.
 */
async function main(): Promise<void> {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const name = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'PulseTrack Administrator';

  if (!email || !password || password.length < 8) {
    console.error(
      'Missing BOOTSTRAP_ADMIN_EMAIL or BOOTSTRAP_ADMIN_PASSWORD (min 8 characters).'
    );
    process.exit(1);
  }

  if (!admin.apps.length) {
    admin.initializeApp();
  }

  const auth = admin.auth();
  const db = admin.firestore();
  const now = new Date().toISOString();

  let userRecord: admin.auth.UserRecord;
  try {
    userRecord = await auth.getUserByEmail(email);
    console.log(`Existing user found (${userRecord.uid}); promoting to admin.`);
  } catch {
    userRecord = await auth.createUser({
      email,
      password,
      displayName: name,
    });
    console.log(`Created new admin Auth user (${userRecord.uid}).`);
  }

  await auth.setCustomUserClaims(userRecord.uid, { role: 'admin' });

  await db.collection('users').doc(userRecord.uid).set(
    {
      id: userRecord.uid,
      name,
      email,
      role: 'admin',
      status: 'active',
      department: 'Operations & Coaching Quality',
      permissionsLevel: 'super_admin',
      createdAt: now,
      updatedAt: now,
      createdBy: 'bootstrap-script',
      updatedBy: 'bootstrap-script',
    },
    { merge: true }
  );

  await db.collection('auditLogs').add({
    action: 'FIRST_ADMIN_BOOTSTRAPPED',
    actorUid: userRecord.uid,
    actorRole: 'admin',
    targetCollection: 'users',
    targetId: userRecord.uid,
    summary: 'Initial administrator provisioned via server bootstrap script.',
    createdAt: now,
  });

  console.log('Administrator bootstrap complete.');
}

void main();
