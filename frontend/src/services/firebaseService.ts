import { FirebaseError } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  EmailAuthProvider,
  getIdTokenResult,
  getRedirectResult,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
} from 'firebase/auth';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { DocumentData, QueryConstraint, QueryDocumentSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type {
  AccountStatus,
  ApprovalStatus,
  AuditLog,
  AuthSession,
  BodyMeasurement,
  FitnessGoal,
  FollowUpRecord,
  MealLog,
  Notification,
  NutritionPlan,
  ProgressFeedback,
  ReviewStatus,
  Trainee,
  Trainer,
  User,
  UserPreferences,
  UserRole,
  WorkoutLog,
  WorkoutPlan,
  WorkoutPlanVersion,
  WorkoutSchedule,
} from '../types';
import {
  calculateBmi,
  formatTimeRange12Hour,
  generateTemporaryPassword,
  getTodayIso,
  normalizePhoneNumber,
} from '../utils/formatters';
import {
  resolveEffectiveScheduleStatus,
  validateScheduleSlot,
  validateStatusTransition,
  validateTraineeExcuseRequest,
  validateTraineeWorkoutComplete,
  validateTraineeWorkoutStart,
} from '../utils/scheduleStatus';
import {
  getFirebaseAuth,
  getFirebaseDb,
  getFirebaseFunctions,
  provisionFirebaseAuthAccount,
  USE_CLOUD_FUNCTIONS,
} from './firebase';

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function formatFirebaseError(err: unknown, fallback: string): Error {
  if (err instanceof FirebaseError) {
    switch (err.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return new Error(
          'Invalid email or password. Double-check your credentials, or use Forgot password? to set or reset your password.'
        );
      case 'auth/user-disabled':
        return new Error('This account has been deactivated. Contact an administrator.');
      case 'auth/email-already-in-use':
        return new Error('An account with this email address already exists.');
      case 'auth/weak-password':
        return new Error('Password must be at least 6 characters.');
      case 'auth/too-many-requests':
        return new Error('Too many failed sign-in attempts. Please try again later.');
      case 'auth/popup-closed-by-user':
        return new Error('Google sign-in popup was closed before completing authentication.');
      case 'auth/cancelled-popup-request':
        return new Error('Another sign-in popup is already open. Please complete or close it and try again.');
      case 'auth/popup-blocked':
        return new Error('Sign-in popup was blocked by your browser. Please allow popups and try again.');
      case 'auth/operation-not-allowed':
        return new Error(
          'Google Sign-In is not enabled in Firebase Authentication yet. Enable Google under Firebase Console → Authentication → Sign-in method.'
        );
      case 'auth/unauthorized-domain': {
        const port =
          typeof window !== 'undefined' && window.location.port
            ? `:${window.location.port}`
            : ':5173';
        return new Error(
          `This domain is not authorized for Google Sign-In. Open http://localhost${port}/login (localhost is authorized) or add this host in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      }
      case 'auth/account-exists-with-different-credential':
        return new Error(
          'An account with this email already exists using another sign-in method. Sign in with your email and password.'
        );
      case 'permission-denied':
      case 'functions/permission-denied':
        return new Error('You do not have permission to perform this action.');
      case 'unauthenticated':
      case 'functions/unauthenticated':
        return new Error('Your session has expired. Please sign in again.');
      default:
        return new Error(err.message || fallback);
    }
  }
  if (err instanceof Error) return err;
  return new Error(fallback);
}

function parseRoleClaim(rawRole: unknown, fallbackRole?: UserRole): UserRole {
  if (
    rawRole === 'admin' ||
    rawRole === 'trainer' ||
    rawRole === 'trainee' ||
    rawRole === 'nutrition_professional'
  ) {
    return rawRole;
  }
  return fallbackRole ?? 'trainee';
}

export async function resolveCurrentFirebaseUser(
  options: { requireUserDoc?: boolean } = {}
): Promise<AuthSession | null> {
  const auth = getFirebaseAuth();
  const fbUser = auth.currentUser;
  if (!fbUser) return null;

  const pendingProfile = inFlightGoogleProfilePromises.get(fbUser.uid);
  if (pendingProfile) {
    await pendingProfile.catch(() => {});
  }

  const db = getFirebaseDb();
  const [tokenRes, userSnap] = await Promise.all([
    getIdTokenResult(fbUser),
    getDoc(doc(db, 'users', fbUser.uid)),
  ]);

  const claimRole = tokenRes.claims.role;
  const hasClaimRole =
    claimRole === 'admin' ||
    claimRole === 'trainer' ||
    claimRole === 'trainee' ||
    claimRole === 'nutrition_professional';

  if (options.requireUserDoc && !userSnap.exists() && !hasClaimRole) {
    await signOut(auth).catch(() => {});
    throw new Error(
      `Account profile is missing in Firestore (users/${fbUser.uid}). Contact an administrator to finish provisioning this account.`
    );
  }

  const userData = userSnap.exists() ? (userSnap.data() as Partial<User>) : undefined;
  const role = parseRoleClaim(claimRole, userData?.role);

  const user: User = {
    id: fbUser.uid,
    name: userData?.name ?? fbUser.displayName ?? fbUser.email ?? 'User',
    email: userData?.email ?? fbUser.email ?? '',
    role,
    phone: userData?.phone,
    avatarUrl: userData?.avatarUrl ?? fbUser.photoURL ?? undefined,
    status: userData?.status ?? 'active',
    createdAt: userData?.createdAt ?? fbUser.metadata.creationTime ?? new Date().toISOString(),
    updatedAt: userData?.updatedAt,
    preferences: userData?.preferences,
  };

  return {
    user,
    token: tokenRes.token,
    isDemoMode: false,
  };
}

// ---------------------------------------------------------------------------
// Authentication & Profile
// ---------------------------------------------------------------------------

const inFlightGoogleProfilePromises = new Map<string, Promise<void>>();
let redirectCheckPromise: Promise<string | null> | null = null;

async function ensureGoogleUserProfile(fbUser: FirebaseUser): Promise<void> {
  const existingPromise = inFlightGoogleProfilePromises.get(fbUser.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    const db = getFirebaseDb();
    const userRef = doc(db, 'users', fbUser.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) return;

    const now = new Date().toISOString();
    const todayIso = getTodayIso();
    const displayName =
      fbUser.displayName?.trim() || fbUser.email?.split('@')[0] || 'New Trainee';
    const email = (fbUser.email ?? '').trim().toLowerCase();
    const normalizedPhone = fbUser.phoneNumber ? normalizePhoneNumber(fbUser.phoneNumber) : '';

    const batch = writeBatch(db);
    batch.set(userRef, {
      id: fbUser.uid,
      uid: fbUser.uid,
      userId: fbUser.uid,
      name: displayName,
      email,
      phone: normalizedPhone,
      ...(fbUser.photoURL ? { avatarUrl: fbUser.photoURL } : {}),
      role: 'trainee',
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: fbUser.uid,
      updatedBy: fbUser.uid,
    });

    const traineeDoc: Trainee = {
      id: fbUser.uid,
      uid: fbUser.uid,
      userId: fbUser.uid,
      name: displayName,
      email,
      phone: normalizedPhone,
      ...(fbUser.photoURL ? { avatarUrl: fbUser.photoURL } : {}),
      role: 'trainee',
      status: 'active',
      dateOfBirth: '1998-01-01',
      gender: 'prefer_not_to_say',
      heightCm: 170,
      initialWeightKg: 70,
      currentWeightKg: 70,
      fitnessGoal: 'general_fitness',
      goalSummary: 'Signed in via Google — ready for coach assignment and initial metrics.',
      assignedTrainerId: '',
      trainerId: '',
      assignedTrainerName: 'Unassigned — Pending Coach Assignment',
      startDate: todayIso,
      createdAt: now,
      updatedAt: now,
      createdBy: fbUser.uid,
      updatedBy: fbUser.uid,
    };
    batch.set(doc(db, 'traineeProfiles', fbUser.uid), traineeDoc);
    await batch.commit();
  })().finally(() => {
    inFlightGoogleProfilePromises.delete(fbUser.uid);
  });

  inFlightGoogleProfilePromises.set(fbUser.uid, task);
  return task;
}

export async function completeGoogleRedirectIfPending(): Promise<string | null> {
  if (!redirectCheckPromise) {
    redirectCheckPromise = (async () => {
      try {
        const auth = getFirebaseAuth();
        const result = await getRedirectResult(auth);
        if (result?.user) {
          await ensureGoogleUserProfile(result.user);
        }
        return null;
      } catch (err) {
        return formatFirebaseError(err, 'Google redirect sign-in failed.').message;
      }
    })();
  }
  return redirectCheckPromise;
}

export const firebaseAuthService = {
  async login(email: string, password: string, rememberMe: boolean): Promise<AuthSession> {
    try {
      const auth = getFirebaseAuth();
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithEmailAndPassword(auth, email.trim(), password);
      const session = await resolveCurrentFirebaseUser({ requireUserDoc: true });
      if (!session) {
        throw new Error('Unable to load user profile after sign-in.');
      }
      if (session.user.status === 'inactive') {
        await signOut(auth);
        throw new Error('This account is currently inactive. Contact an administrator.');
      }
      return session;
    } catch (err) {
      throw formatFirebaseError(err, 'Firebase sign-in failed.');
    }
  },

  async loginWithGoogle(rememberMe: boolean): Promise<AuthSession> {
    if (
      typeof window !== 'undefined' &&
      window.location.hostname === '127.0.0.1'
    ) {
      throw new Error(
        `Google Sign-In requires localhost (127.0.0.1 is not authorized in Firebase). Open http://localhost:${window.location.port || '5173'}/login instead.`
      );
    }

    const auth = getFirebaseAuth();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      // Open popup before any await so the browser preserves the user click gesture.
      const cred = await signInWithPopup(auth, provider);
      await ensureGoogleUserProfile(cred.user);

      if (!rememberMe) {
        await setPersistence(auth, browserSessionPersistence).catch(() => {});
      }

      const session = await resolveCurrentFirebaseUser();
      if (!session) {
        throw new Error('Unable to load user profile after Google sign-in.');
      }
      if (session.user.status === 'inactive') {
        await signOut(auth);
        throw new Error('This account is currently inactive. Contact an administrator.');
      }
      return session;
    } catch (err) {
      if (err instanceof FirebaseError && err.code === 'auth/popup-blocked') {
        try {
          await setPersistence(
            auth,
            rememberMe ? browserLocalPersistence : browserSessionPersistence
          ).catch(() => {});
          await signInWithRedirect(auth, provider);
          // Browser navigates away to Google sign-in; keep caller pending until redirect occurs.
          return new Promise<AuthSession>(() => {});
        } catch (redirectErr) {
          throw formatFirebaseError(redirectErr, 'Google redirect sign-in failed.');
        }
      }
      throw formatFirebaseError(err, 'Google sign-in failed.');
    }
  },

  async logout(): Promise<void> {
    const auth = getFirebaseAuth();
    await signOut(auth);
  },

  async sendPasswordReset(email: string): Promise<void> {
    try {
      const auth = getFirebaseAuth();
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to send password reset email.');
    }
  },

  async updateProfile(
    userId: string,
    updates: Partial<Pick<User, 'name' | 'phone'>>
  ): Promise<User> {
    try {
      const db = getFirebaseDb();
      const now = new Date().toISOString();
      await updateDoc(doc(db, 'users', userId), {
        ...updates,
        updatedAt: now,
        updatedBy: userId,
      });
      const updatedSnap = await getDoc(doc(db, 'users', userId));
      if (!updatedSnap.exists()) {
        throw new Error('User profile document not found.');
      }
      return updatedSnap.data() as User;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update profile.');
    }
  },

  async updatePreferences(userId: string, preferences: UserPreferences): Promise<UserPreferences> {
    try {
      const db = getFirebaseDb();
      await updateDoc(doc(db, 'users', userId), {
        preferences,
        updatedAt: new Date().toISOString(),
        updatedBy: userId,
      });
      return preferences;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to save preferences.');
    }
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    try {
      const auth = getFirebaseAuth();
      const fbUser = auth.currentUser;
      if (!fbUser || !fbUser.email) {
        throw new Error('No authenticated Firebase user found.');
      }
      const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
      await reauthenticateWithCredential(fbUser, cred);
      await updatePassword(fbUser, newPassword);
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update password.');
    }
  },
};

// ---------------------------------------------------------------------------
// Generic Pagination Helper
// ---------------------------------------------------------------------------

export interface FirestorePageResult<T> {
  items: T[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
}

async function fetchCollection<T>(
  collectionName: string,
  constraints: QueryConstraint[] = [],
  pageLimit = 50,
  cursor?: QueryDocumentSnapshot<DocumentData> | null
): Promise<FirestorePageResult<T>> {
  const db = getFirebaseDb();
  const baseConstraints = [...constraints, limit(pageLimit)];
  if (cursor) {
    baseConstraints.push(startAfter(cursor));
  }
  const q = query(collection(db, collectionName), ...baseConstraints);
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
  const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
  return { items, lastDoc };
}

// ---------------------------------------------------------------------------
// Trainees & Trainers (Admin provisioning via Cloud Function + Firestore CRUD)
// ---------------------------------------------------------------------------

export const firebaseTraineeService = {
  async list(role?: UserRole, uid?: string): Promise<Trainee[]> {
    try {
      if (role === 'trainee' && uid) {
        const snap = await getDoc(doc(getFirebaseDb(), 'traineeProfiles', uid));
        return snap.exists() ? [{ ...(snap.data() as Trainee), id: snap.id }] : [];
      }
      const constraints: QueryConstraint[] = [];
      if (role === 'trainer' && uid) {
        constraints.push(where('assignedTrainerId', '==', uid));
      }
      // Sort client-side so profiles missing createdAt are never silently omitted.
      const res = await fetchCollection<Trainee>('traineeProfiles', constraints, 100);
      return [...res.items].sort((a, b) =>
        (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
      );
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch trainees from Firestore.');
    }
  },

  async getById(id: string): Promise<Trainee> {
    try {
      const db = getFirebaseDb();
      const snap = await getDoc(doc(db, 'traineeProfiles', id));
      if (!snap.exists()) {
        throw new Error('Trainee profile not found.');
      }
      return { ...(snap.data() as Trainee), id: snap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to load trainee profile.');
    }
  },

  async create(
    input: Omit<Trainee, 'id' | 'role' | 'createdAt' | 'currentWeightKg' | 'assignedTrainerName' | 'status'> & {
      password?: string;
    }
  ): Promise<Trainee> {
    try {
      const db = getFirebaseDb();
      const trainerSnap = input.assignedTrainerId
        ? await getDoc(doc(db, 'trainerProfiles', input.assignedTrainerId))
        : null;
      if (input.assignedTrainerId && !trainerSnap?.exists()) {
        throw new Error('Selected trainer profile was not found in Firestore.');
      }
      const trainerName = trainerSnap?.exists()
        ? ((trainerSnap.data() as Trainer).name ?? 'Assigned Coach')
        : 'Unassigned';
      const normalizedEmail = input.email.trim().toLowerCase();
      const normalizedPhone = input.phone ? normalizePhoneNumber(input.phone) : '';
      const tempPassword = input.password || generateTemporaryPassword();

      if (USE_CLOUD_FUNCTIONS) {
        const functions = getFirebaseFunctions();
        const provision = httpsCallable<Record<string, unknown>, { uid: string }>(
          functions,
          'provisionUser'
        );
        const result = await provision({
          ...input,
          email: normalizedEmail,
          phone: normalizedPhone,
          trainerId: input.assignedTrainerId,
          password: tempPassword,
          role: 'trainee',
          assignedTrainerName: trainerName,
        });
        return this.getById(result.data.uid);
      }

      const actor = await resolveCurrentFirebaseUser();
      if (!actor || actor.user.role !== 'admin') {
        throw new Error('Only administrators can provision trainee accounts.');
      }

      const uid = await provisionFirebaseAuthAccount(normalizedEmail, tempPassword, input.name);
      const now = new Date().toISOString();
      const batch = writeBatch(db);

      batch.set(doc(db, 'users', uid), {
        id: uid,
        uid,
        userId: uid,
        name: input.name.trim(),
        email: normalizedEmail,
        phone: normalizedPhone,
        role: 'trainee',
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdBy: actor.user.id,
        updatedBy: actor.user.id,
      });

      const traineeDoc: Trainee = {
        id: uid,
        uid,
        userId: uid,
        name: input.name.trim(),
        email: normalizedEmail,
        phone: normalizedPhone,
        role: 'trainee',
        status: 'active',
        dateOfBirth: input.dateOfBirth,
        gender: input.gender,
        heightCm: input.heightCm,
        initialWeightKg: input.initialWeightKg,
        currentWeightKg: input.initialWeightKg,
        ...(input.targetWeightKg !== undefined ? { targetWeightKg: input.targetWeightKg } : {}),
        fitnessGoal: input.fitnessGoal,
        goalSummary: input.goalSummary ?? '',
        assignedTrainerId: input.assignedTrainerId,
        trainerId: input.assignedTrainerId,
        assignedTrainerName: trainerName,
        startDate: input.startDate,
        createdAt: now,
        updatedAt: now,
        createdBy: actor.user.id,
        updatedBy: actor.user.id,
      };
      batch.set(doc(db, 'traineeProfiles', uid), traineeDoc);

      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'USER_PROVISIONED',
        actorUid: actor.user.id,
        actorRole: actor.user.role,
        targetCollection: 'traineeProfiles',
        targetId: uid,
        summary: `Provisioned trainee account for ${input.name}.`,
        metadata: { assignedRole: 'trainee' },
        createdAt: now,
      });

      const notifRef = doc(collection(db, 'notifications'));
      batch.set(notifRef, {
        id: notifRef.id,
        userId: uid,
        title: 'Account Ready',
        message: 'Your PulseTrack account has been provisioned. Review your dashboard to begin.',
        type: 'info',
        isRead: false,
        createdAt: now,
        link: '/trainee/dashboard',
      });

      await batch.commit();
      return traineeDoc;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to provision trainee account.');
    }
  },

  async update(id: string, updates: Partial<Trainee>, actorUid?: string): Promise<Trainee> {
    try {
      const db = getFirebaseDb();
      const now = new Date().toISOString();
      const nextUpdates: Record<string, unknown> = {
        ...updates,
        ...(updates.email !== undefined ? { email: updates.email.trim().toLowerCase() } : {}),
        ...(updates.phone !== undefined
          ? { phone: updates.phone ? normalizePhoneNumber(updates.phone) : '' }
          : {}),
        updatedAt: now,
        ...(actorUid ? { updatedBy: actorUid } : {}),
      };

      const nextTrainerId = updates.assignedTrainerId ?? updates.trainerId;
      if (nextTrainerId) {
        const trainerSnap = await getDoc(doc(db, 'trainerProfiles', nextTrainerId));
        if (trainerSnap.exists()) {
          nextUpdates.assignedTrainerId = nextTrainerId;
          nextUpdates.trainerId = nextTrainerId;
          nextUpdates.assignedTrainerName = (trainerSnap.data() as Trainer).name;
        }
      }

      await updateDoc(
        doc(db, 'traineeProfiles', id),
        stripUndefinedDeep(nextUpdates)
      );
      return this.getById(id);
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update trainee profile.');
    }
  },

  async setStatus(id: string, status: AccountStatus): Promise<Trainee> {
    try {
      const db = getFirebaseDb();
      const now = new Date().toISOString();

      if (USE_CLOUD_FUNCTIONS) {
        const functions = getFirebaseFunctions();
        const updateAccess = httpsCallable<{ targetUid: string; status: AccountStatus }, unknown>(
          functions,
          'updateUserAccess'
        );
        await updateAccess({ targetUid: id, status });
        await updateDoc(doc(db, 'traineeProfiles', id), {
          status,
          updatedAt: now,
        });
        return this.getById(id);
      }

      const actor = await resolveCurrentFirebaseUser();
      if (!actor || actor.user.role !== 'admin') {
        throw new Error('Only administrators can update trainee account status.');
      }

      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', id),
        { status, updatedAt: now, updatedBy: actor.user.id },
        { merge: true }
      );
      batch.update(doc(db, 'traineeProfiles', id), {
        status,
        updatedAt: now,
        updatedBy: actor.user.id,
      });
      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'USER_ACCESS_UPDATED',
        actorUid: actor.user.id,
        actorRole: actor.user.role,
        targetCollection: 'traineeProfiles',
        targetId: id,
        summary: `Updated trainee account status to ${status}.`,
        metadata: { status },
        createdAt: now,
      });
      await batch.commit();
      return this.getById(id);
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update trainee account status.');
    }
  },
};

export const firebaseTrainerService = {
  async list(): Promise<Trainer[]> {
    try {
      const res = await fetchCollection<Trainer>(
        'trainerProfiles',
        [orderBy('createdAt', 'desc')],
        100
      );
      return res.items;
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch trainers from Firestore.');
    }
  },

  async create(
    input: Omit<Trainer, 'id' | 'role' | 'createdAt'> & { password?: string }
  ): Promise<Trainer> {
    try {
      const tempPassword = input.password || generateTemporaryPassword();
      const db = getFirebaseDb();

      if (USE_CLOUD_FUNCTIONS) {
        const functions = getFirebaseFunctions();
        const provision = httpsCallable<Record<string, unknown>, { uid: string }>(
          functions,
          'provisionUser'
        );
        const res = await provision({
          ...input,
          password: tempPassword,
          role: 'trainer',
        });
        const snap = await getDoc(doc(db, 'trainerProfiles', res.data.uid));
        if (!snap.exists()) throw new Error('Provisioned trainer profile not found.');
        return { ...(snap.data() as Trainer), id: snap.id };
      }

      const actor = await resolveCurrentFirebaseUser();
      if (!actor || actor.user.role !== 'admin') {
        throw new Error('Only administrators can provision trainer accounts.');
      }

      const uid = await provisionFirebaseAuthAccount(input.email, tempPassword, input.name);
      const now = new Date().toISOString();
      const batch = writeBatch(db);

      batch.set(doc(db, 'users', uid), {
        id: uid,
        name: input.name,
        email: input.email.trim(),
        phone: input.phone ?? '',
        role: 'trainer',
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdBy: actor.user.id,
        updatedBy: actor.user.id,
      });

      const trainerDoc: Trainer = {
        id: uid,
        name: input.name,
        email: input.email.trim(),
        phone: input.phone ?? '',
        role: 'trainer',
        status: 'active',
        specialization: input.specialization,
        certifications: input.certifications,
        yearsExperience: input.yearsExperience,
        maxTrainees: input.maxTrainees,
        bio: input.bio ?? '',
        createdAt: now,
        updatedAt: now,
        createdBy: actor.user.id,
        updatedBy: actor.user.id,
      };
      batch.set(doc(db, 'trainerProfiles', uid), trainerDoc);

      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'USER_PROVISIONED',
        actorUid: actor.user.id,
        actorRole: actor.user.role,
        targetCollection: 'trainerProfiles',
        targetId: uid,
        summary: `Provisioned trainer account for ${input.name}.`,
        metadata: { assignedRole: 'trainer' },
        createdAt: now,
      });

      await batch.commit();
      return trainerDoc;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to provision trainer account.');
    }
  },

  async update(id: string, updates: Partial<Trainer>): Promise<Trainer> {
    try {
      const db = getFirebaseDb();
      const now = new Date().toISOString();

      if (updates.status) {
        if (USE_CLOUD_FUNCTIONS) {
          const functions = getFirebaseFunctions();
          const updateAccess = httpsCallable<
            { targetUid: string; status: AccountStatus },
            unknown
          >(functions, 'updateUserAccess');
          await updateAccess({ targetUid: id, status: updates.status });
        } else {
          const actor = await resolveCurrentFirebaseUser();
          if (!actor || actor.user.role !== 'admin') {
            throw new Error('Only administrators can change trainer account status.');
          }
          const batch = writeBatch(db);
          batch.set(
            doc(db, 'users', id),
            { status: updates.status, updatedAt: now, updatedBy: actor.user.id },
            { merge: true }
          );
          const auditRef = doc(collection(db, 'auditLogs'));
          batch.set(auditRef, {
            id: auditRef.id,
            action: 'USER_ACCESS_UPDATED',
            actorUid: actor.user.id,
            actorRole: actor.user.role,
            targetCollection: 'trainerProfiles',
            targetId: id,
            summary: `Updated trainer status to ${updates.status}.`,
            metadata: { status: updates.status },
            createdAt: now,
          });
          await batch.commit();
        }
      }

      await updateDoc(
        doc(db, 'trainerProfiles', id),
        stripUndefinedDeep({
          ...updates,
          updatedAt: now,
        })
      );
      const snap = await getDoc(doc(db, 'trainerProfiles', id));
      return { ...(snap.data() as Trainer), id: snap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update trainer profile.');
    }
  },
};

// ---------------------------------------------------------------------------
// Fitness Goals
// ---------------------------------------------------------------------------

export const firebaseFitnessGoalService = {
  async list(traineeId?: string): Promise<FitnessGoal[]> {
    try {
      const constraints: QueryConstraint[] = [];
      if (traineeId) constraints.push(where('traineeId', '==', traineeId));
      const res = await fetchCollection<FitnessGoal>('fitnessGoals', constraints, 50);
      return res.items;
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to load fitness goals.');
    }
  },

  async create(input: Omit<FitnessGoal, 'id'>): Promise<FitnessGoal> {
    try {
      const db = getFirebaseDb();
      const ref = doc(collection(db, 'fitnessGoals'));
      const now = new Date().toISOString();
      const payload: FitnessGoal = stripUndefinedDeep({
        ...input,
        id: ref.id,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(ref, payload);
      return payload;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to save fitness goal.');
    }
  },
};

// ---------------------------------------------------------------------------
// Workout Plans & Versions
// ---------------------------------------------------------------------------

export const firebaseWorkoutPlanService = {
  async list(role?: UserRole, uid?: string): Promise<WorkoutPlan[]> {
    try {
      const constraints: QueryConstraint[] = [];
      if (role === 'trainee' && uid) {
        constraints.push(where('assignedTraineeIds', 'array-contains', uid));
      }
      const res = await fetchCollection<WorkoutPlan>('workoutPlans', constraints, 100);
      return res.items;
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch workout plans.');
    }
  },

  subscribe(
    role: UserRole | undefined,
    uid: string | undefined,
    onData: (plans: WorkoutPlan[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    const db = getFirebaseDb();
    const constraints: QueryConstraint[] = [];
    if (role === 'trainee' && uid) {
      constraints.push(where('assignedTraineeIds', 'array-contains', uid));
    }
    const q = query(collection(db, 'workoutPlans'), ...constraints, limit(100));
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({
          ...(d.data() as WorkoutPlan),
          id: d.id,
        }));
        onData(items);
      },
      (err) => {
        onError?.(formatFirebaseError(err, 'Failed to sync workout plans.'));
      }
    );
  },

  async create(
    input: Omit<WorkoutPlan, 'id' | 'version' | 'versionHistory' | 'isActive'>,
    actorUid?: string
  ): Promise<WorkoutPlan> {
    try {
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      const planRef = doc(collection(db, 'workoutPlans'));
      const versionRef = doc(collection(db, 'workoutPlanVersions'));
      const now = new Date().toISOString();

      const initialVersion: WorkoutPlanVersion = {
        id: versionRef.id,
        planId: planRef.id,
        version: 1,
        updatedAt: now,
        updatedBy: input.createdBy,
        changeSummary: 'Initial workout plan created.',
      };

      const plan: WorkoutPlan = stripUndefinedDeep({
        ...input,
        id: planRef.id,
        createdById: actorUid ?? input.createdById,
        version: 1,
        isActive: true,
        versionHistory: [initialVersion],
        createdAt: now,
        updatedAt: now,
        updatedBy: actorUid,
      });

      batch.set(planRef, plan);
      batch.set(versionRef, stripUndefinedDeep(initialVersion));
      await batch.commit();
      return plan;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to create workout plan.');
    }
  },

  async update(
    id: string,
    updates: Partial<WorkoutPlan>,
    updatedBy: string,
    changeSummary: string,
    actorUid?: string
  ): Promise<WorkoutPlan> {
    try {
      const db = getFirebaseDb();
      const planRef = doc(db, 'workoutPlans', id);
      const snap = await getDoc(planRef);
      if (!snap.exists()) throw new Error('Workout plan not found.');
      const existing = snap.data() as WorkoutPlan;

      const nextVersion = (existing.version ?? 1) + 1;
      const now = new Date().toISOString();
      const versionRef = doc(collection(db, 'workoutPlanVersions'));
      const versionEntry: WorkoutPlanVersion = {
        id: versionRef.id,
        planId: id,
        version: nextVersion,
        updatedAt: now,
        updatedBy,
        changeSummary,
      };

      const batch = writeBatch(db);
      const merged: WorkoutPlan = stripUndefinedDeep({
        ...existing,
        ...updates,
        version: nextVersion,
        versionHistory: [...(existing.versionHistory ?? []), versionEntry],
        updatedAt: now,
        updatedBy: actorUid,
      });
      batch.update(
        planRef,
        stripUndefinedDeep({
          ...updates,
          version: nextVersion,
          versionHistory: merged.versionHistory,
          updatedAt: now,
          ...(actorUid ? { updatedBy: actorUid } : {}),
        })
      );
      batch.set(versionRef, stripUndefinedDeep(versionEntry));
      await batch.commit();
      return merged;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update workout plan.');
    }
  },

  async assignToTrainees(planId: string, traineeIds: string[]): Promise<WorkoutPlan> {
    try {
      const db = getFirebaseDb();
      const actor = await resolveCurrentFirebaseUser();
      if (!actor || (actor.user.role !== 'admin' && actor.user.role !== 'trainer')) {
        throw new Error('Only administrators and trainers can assign workout plans.');
      }

      const planRef = doc(db, 'workoutPlans', planId);
      const planSnap = await getDoc(planRef);
      if (!planSnap.exists()) throw new Error('Workout plan not found.');
      const existing = planSnap.data() as WorkoutPlan;
      const prevAssigned = existing.assignedTraineeIds ?? [];
      const uniqueTraineeIds = Array.from(new Set(traineeIds.filter(Boolean)));
      const now = new Date().toISOString();
      const batch = writeBatch(db);

      let canonicalIds: string[];
      if (actor.user.role === 'trainer') {
        const ownRes = await fetchCollection<Trainee>(
          'traineeProfiles',
          [where('assignedTrainerId', '==', actor.user.id)],
          100
        );
        const ownByKey = new Map<string, Trainee>();
        const ownKeys = new Set<string>();
        for (const t of ownRes.items) {
          ownByKey.set(t.id, t);
          ownKeys.add(t.id);
          if (t.uid) {
            ownByKey.set(t.uid, t);
            ownKeys.add(t.uid);
          }
          if (t.userId) {
            ownByKey.set(t.userId, t);
            ownKeys.add(t.userId);
          }
        }

        const preservedOtherIds = prevAssigned.filter((oldId) => !ownKeys.has(oldId));
        const selectedOwn: Array<{ profileDocId: string; authId: string }> = [];
        const seenAuthIds = new Set<string>();
        for (const tid of uniqueTraineeIds) {
          const own = ownByKey.get(tid);
          if (!own) {
            if (preservedOtherIds.includes(tid)) continue;
            throw new Error('You can only assign plans to trainees assigned to you.');
          }
          const authId = own.id || own.uid || tid;
          if (!seenAuthIds.has(authId)) {
            seenAuthIds.add(authId);
            selectedOwn.push({ profileDocId: own.id, authId });
          }
        }

        const selectedOwnAuthIds = new Set(selectedOwn.map((t) => t.authId));
        const selectedOwnDocIds = new Set(selectedOwn.map((t) => t.profileDocId));
        canonicalIds = Array.from(new Set([...preservedOtherIds, ...selectedOwnAuthIds]));

        batch.update(planRef, {
          assignedTraineeIds: canonicalIds,
          updatedAt: now,
          updatedBy: actor.user.id,
        });

        for (const { profileDocId, authId } of selectedOwn) {
          batch.update(doc(db, 'traineeProfiles', profileDocId), {
            currentWorkoutPlanId: planId,
            updatedAt: now,
            updatedBy: actor.user.id,
          });
          if (!prevAssigned.includes(authId) && !prevAssigned.includes(profileDocId)) {
            const notifRef = doc(collection(db, 'notifications'));
            batch.set(notifRef, {
              id: notifRef.id,
              userId: authId,
              title: 'Workout plan assigned',
              message: `You were assigned "${existing.name}".`,
              type: 'info',
              isRead: false,
              createdAt: now,
              link: '/trainee/workouts',
            });
          }
        }

        for (const own of ownRes.items) {
          const wasAssigned =
            prevAssigned.includes(own.id) ||
            Boolean(own.uid && prevAssigned.includes(own.uid)) ||
            Boolean(own.userId && prevAssigned.includes(own.userId));
          const stillAssigned =
            selectedOwnDocIds.has(own.id) ||
            selectedOwnAuthIds.has(own.id) ||
            Boolean(own.uid && selectedOwnAuthIds.has(own.uid));
          if (wasAssigned && !stillAssigned && own.currentWorkoutPlanId === planId) {
            batch.update(doc(db, 'traineeProfiles', own.id), {
              currentWorkoutPlanId: null,
              updatedAt: now,
              updatedBy: actor.user.id,
            });
          }
        }
      } else {
        const resolvedTrainees: Array<{ profileDocId: string; authId: string }> = [];
        const seenAuthIds = new Set<string>();
        for (const tid of uniqueTraineeIds) {
          const traineeSnap = await getDoc(doc(db, 'traineeProfiles', tid));
          if (!traineeSnap.exists()) {
            throw new Error(`Trainee profile "${tid}" was not found in Firestore.`);
          }
          const profile = traineeSnap.data() as Trainee;
          // Authoritative Firestore doc ID (=== Firebase Auth UID) takes precedence over any legacy uid field.
          const authId = traineeSnap.id || profile?.uid || tid;
          if (!seenAuthIds.has(authId)) {
            seenAuthIds.add(authId);
            resolvedTrainees.push({ profileDocId: traineeSnap.id, authId });
          }
        }
        canonicalIds = resolvedTrainees.map((t) => t.authId);
        const assignedProfileDocIds = new Set(resolvedTrainees.map((t) => t.profileDocId));

        batch.update(planRef, {
          assignedTraineeIds: canonicalIds,
          updatedAt: now,
          updatedBy: actor.user.id,
        });

        for (const { profileDocId } of resolvedTrainees) {
          batch.update(doc(db, 'traineeProfiles', profileDocId), {
            currentWorkoutPlanId: planId,
            updatedAt: now,
            updatedBy: actor.user.id,
          });
        }
        for (const oldTid of prevAssigned) {
          if (!canonicalIds.includes(oldTid) && !assignedProfileDocIds.has(oldTid)) {
            const oldSnap = await getDoc(doc(db, 'traineeProfiles', oldTid));
            if (oldSnap.exists()) {
              batch.update(doc(db, 'traineeProfiles', oldSnap.id), {
                currentWorkoutPlanId: null,
                updatedAt: now,
                updatedBy: actor.user.id,
              });
            }
          }
        }

        for (const tid of canonicalIds) {
          if (!prevAssigned.includes(tid)) {
            const notifRef = doc(collection(db, 'notifications'));
            batch.set(notifRef, {
              id: notifRef.id,
              userId: tid,
              title: 'Workout plan assigned',
              message: `You were assigned "${existing.name}".`,
              type: 'info',
              isRead: false,
              createdAt: now,
              link: '/trainee/workouts',
            });
          }
        }
      }

      await batch.commit();
      return { ...existing, assignedTraineeIds: canonicalIds, updatedAt: now };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to assign workout plan.');
    }
  },

  async setApprovalStatus(
    planId: string,
    approvalStatus: ApprovalStatus
  ): Promise<WorkoutPlan> {
    try {
      const db = getFirebaseDb();
      const statusForFn =
        approvalStatus === 'revision_requested' ? 'revision_requested' : 'approved';

      if (USE_CLOUD_FUNCTIONS) {
        const functions = getFirebaseFunctions();
        const approveFn = httpsCallable<
          { planId: string; approvalStatus: 'approved' | 'revision_requested' },
          unknown
        >(functions, 'approveWorkoutPlan');
        await approveFn({ planId, approvalStatus: statusForFn });

        const snap = await getDoc(doc(db, 'workoutPlans', planId));
        return { ...(snap.data() as WorkoutPlan), id: snap.id };
      }

      const actor = await resolveCurrentFirebaseUser();
      if (!actor || actor.user.role !== 'admin') {
        throw new Error('Only administrators can approve workout plans.');
      }

      const planRef = doc(db, 'workoutPlans', planId);
      const snap = await getDoc(planRef);
      if (!snap.exists()) throw new Error('Workout plan not found.');
      const existing = snap.data() as WorkoutPlan;

      const now = new Date().toISOString();
      const nextVersion = (existing.version ?? 1) + 1;
      const versionRef = doc(collection(db, 'workoutPlanVersions'));
      const versionEntry: WorkoutPlanVersion = {
        id: versionRef.id,
        planId,
        version: nextVersion,
        updatedAt: now,
        updatedBy: actor.user.name,
        changeSummary: `Approval status set to ${statusForFn.replace('_', ' ')}`,
      };

      const batch = writeBatch(db);
      batch.update(planRef, {
        approvalStatus: statusForFn,
        approvedBy: statusForFn === 'approved' ? actor.user.name : null,
        approvedAt: statusForFn === 'approved' ? now : null,
        version: nextVersion,
        versionHistory: [...(existing.versionHistory ?? []), versionEntry],
        updatedAt: now,
        updatedBy: actor.user.id,
      });
      batch.set(versionRef, versionEntry);

      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'WORKOUT_PLAN_APPROVAL',
        actorUid: actor.user.id,
        actorRole: actor.user.role,
        targetCollection: 'workoutPlans',
        targetId: planId,
        summary: `Workout plan status changed to ${statusForFn}.`,
        metadata: { approvalStatus: statusForFn },
        createdAt: now,
      });

      if (existing.createdById) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: existing.createdById,
          title: `Workout plan ${statusForFn === 'approved' ? 'approved' : 'needs revision'}`,
          message: `"${existing.name}" was reviewed by ${actor.user.name}.`,
          type: statusForFn === 'approved' ? 'success' : 'warning',
          isRead: false,
          createdAt: now,
          link: '/workout-plans',
        });
      }

      await batch.commit();
      const updatedSnap = await getDoc(planRef);
      return { ...(updatedSnap.data() as WorkoutPlan), id: updatedSnap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to approve workout plan.');
    }
  },
};

// ---------------------------------------------------------------------------
// Nutrition Plans
// ---------------------------------------------------------------------------

export const firebaseNutritionPlanService = {
  async list(role?: UserRole, uid?: string): Promise<NutritionPlan[]> {
    try {
      const constraints: QueryConstraint[] = [];
      if (role === 'trainee' && uid) {
        constraints.push(
          where('assignedTraineeIds', 'array-contains', uid),
          where('approvalStatus', '==', 'approved')
        );
      }
      const res = await fetchCollection<NutritionPlan>('nutritionPlans', constraints, 100);
      return role === 'trainee'
        ? res.items.filter((p) => (p.approvalStatus ?? '').trim().toLowerCase() === 'approved')
        : res.items;
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch nutrition plans.');
    }
  },

  subscribe(
    role: UserRole | undefined,
    uid: string | undefined,
    onData: (plans: NutritionPlan[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    const db = getFirebaseDb();
    const constraints: QueryConstraint[] = [];
    if (role === 'trainee' && uid) {
      constraints.push(
        where('assignedTraineeIds', 'array-contains', uid),
        where('approvalStatus', '==', 'approved')
      );
    }
    const q = query(collection(db, 'nutritionPlans'), ...constraints, limit(100));
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            ...(d.data() as NutritionPlan),
            id: d.id,
          }))
          .filter(
            (p) =>
              role !== 'trainee' ||
              (p.approvalStatus ?? '').trim().toLowerCase() === 'approved'
          );
        onData(items);
      },
      (err) => {
        onError?.(formatFirebaseError(err, 'Failed to sync nutrition plans.'));
      }
    );
  },

  async create(
    input: Omit<NutritionPlan, 'id' | 'updatedAt'>,
    actorUid?: string
  ): Promise<NutritionPlan> {
    try {
      const db = getFirebaseDb();
      const ref = doc(collection(db, 'nutritionPlans'));
      const now = new Date().toISOString();
      const normalizedStatus = (input.approvalStatus ?? 'pending_review')
        .trim()
        .toLowerCase() as ApprovalStatus;
      const payload: NutritionPlan = stripUndefinedDeep({
        ...input,
        approvalStatus: normalizedStatus,
        id: ref.id,
        createdById: actorUid ?? input.createdById,
        createdAt: now,
        updatedAt: now,
        updatedBy: actorUid,
      });
      await setDoc(ref, payload);
      return payload;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to create nutrition plan.');
    }
  },

  async update(id: string, updates: Partial<NutritionPlan>, actorUid?: string): Promise<NutritionPlan> {
    try {
      const db = getFirebaseDb();
      const now = new Date().toISOString();
      const normalizedUpdates: Partial<NutritionPlan> = {
        ...updates,
        ...(updates.approvalStatus
          ? {
              approvalStatus: updates.approvalStatus
                .trim()
                .toLowerCase() as ApprovalStatus,
            }
          : {}),
      };
      await updateDoc(
        doc(db, 'nutritionPlans', id),
        stripUndefinedDeep({
          ...normalizedUpdates,
          updatedAt: now,
          ...(actorUid ? { updatedBy: actorUid } : {}),
        })
      );
      const snap = await getDoc(doc(db, 'nutritionPlans', id));
      return { ...(snap.data() as NutritionPlan), id: snap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update nutrition plan.');
    }
  },

  async assignToTrainees(planId: string, traineeIds: string[]): Promise<NutritionPlan> {
    try {
      const db = getFirebaseDb();
      const actor = await resolveCurrentFirebaseUser();
      if (
        !actor ||
        (actor.user.role !== 'admin' &&
          actor.user.role !== 'trainer' &&
          actor.user.role !== 'nutrition_professional')
      ) {
        throw new Error('You do not have permission to assign nutrition plans.');
      }

      const planRef = doc(db, 'nutritionPlans', planId);
      const snap = await getDoc(planRef);
      if (!snap.exists()) throw new Error('Nutrition plan not found.');
      const existing = snap.data() as NutritionPlan;
      const prevAssigned = existing.assignedTraineeIds ?? [];
      const uniqueTraineeIds = Array.from(new Set(traineeIds.filter(Boolean)));
      const now = new Date().toISOString();
      const batch = writeBatch(db);

      let canonicalIds: string[];
      if (actor.user.role === 'trainer') {
        const ownRes = await fetchCollection<Trainee>(
          'traineeProfiles',
          [where('assignedTrainerId', '==', actor.user.id)],
          100
        );
        const ownByKey = new Map<string, Trainee>();
        const ownKeys = new Set<string>();
        for (const t of ownRes.items) {
          ownByKey.set(t.id, t);
          ownKeys.add(t.id);
          if (t.uid) {
            ownByKey.set(t.uid, t);
            ownKeys.add(t.uid);
          }
          if (t.userId) {
            ownByKey.set(t.userId, t);
            ownKeys.add(t.userId);
          }
        }

        const preservedOtherIds = prevAssigned.filter((oldId) => !ownKeys.has(oldId));
        const selectedOwn: Array<{ profileDocId: string; authId: string }> = [];
        const seenAuthIds = new Set<string>();
        for (const tid of uniqueTraineeIds) {
          const own = ownByKey.get(tid);
          if (!own) {
            if (preservedOtherIds.includes(tid)) continue;
            throw new Error('You can only assign plans to trainees assigned to you.');
          }
          const authId = own.id || own.uid || tid;
          if (!seenAuthIds.has(authId)) {
            seenAuthIds.add(authId);
            selectedOwn.push({ profileDocId: own.id, authId });
          }
        }

        const selectedOwnAuthIds = new Set(selectedOwn.map((t) => t.authId));
        const selectedOwnDocIds = new Set(selectedOwn.map((t) => t.profileDocId));
        canonicalIds = Array.from(new Set([...preservedOtherIds, ...selectedOwnAuthIds]));

        batch.update(planRef, {
          assignedTraineeIds: canonicalIds,
          updatedAt: now,
          updatedBy: actor.user.id,
        });

        for (const { profileDocId, authId } of selectedOwn) {
          batch.update(doc(db, 'traineeProfiles', profileDocId), {
            currentNutritionPlanId: planId,
            updatedAt: now,
            updatedBy: actor.user.id,
          });
          if (!prevAssigned.includes(authId) && !prevAssigned.includes(profileDocId)) {
            const notifRef = doc(collection(db, 'notifications'));
            batch.set(notifRef, {
              id: notifRef.id,
              userId: authId,
              title: 'Nutrition plan assigned',
              message: `You were assigned "${existing.name}".`,
              type: 'info',
              isRead: false,
              createdAt: now,
              link: '/trainee/nutrition',
            });
          }
        }

        for (const own of ownRes.items) {
          const wasAssigned =
            prevAssigned.includes(own.id) ||
            Boolean(own.uid && prevAssigned.includes(own.uid)) ||
            Boolean(own.userId && prevAssigned.includes(own.userId));
          const stillAssigned =
            selectedOwnDocIds.has(own.id) ||
            selectedOwnAuthIds.has(own.id) ||
            Boolean(own.uid && selectedOwnAuthIds.has(own.uid));
          if (wasAssigned && !stillAssigned && own.currentNutritionPlanId === planId) {
            batch.update(doc(db, 'traineeProfiles', own.id), {
              currentNutritionPlanId: null,
              updatedAt: now,
              updatedBy: actor.user.id,
            });
          }
        }
      } else {
        const resolvedTrainees: Array<{ profileDocId: string; authId: string }> = [];
        const seenAuthIds = new Set<string>();
        for (const tid of uniqueTraineeIds) {
          const traineeSnap = await getDoc(doc(db, 'traineeProfiles', tid));
          if (!traineeSnap.exists()) {
            throw new Error(`Trainee profile "${tid}" was not found in Firestore.`);
          }
          const profile = traineeSnap.data() as Trainee;
          // Authoritative Firestore doc ID (=== Firebase Auth UID) takes precedence over any legacy uid field.
          const authId = traineeSnap.id || profile?.uid || tid;
          if (!seenAuthIds.has(authId)) {
            seenAuthIds.add(authId);
            resolvedTrainees.push({ profileDocId: traineeSnap.id, authId });
          }
        }
        canonicalIds = resolvedTrainees.map((t) => t.authId);
        const assignedProfileDocIds = new Set(resolvedTrainees.map((t) => t.profileDocId));

        batch.update(planRef, {
          assignedTraineeIds: canonicalIds,
          updatedAt: now,
          updatedBy: actor.user.id,
        });

        for (const { profileDocId, authId } of resolvedTrainees) {
          if (actor.user.role === 'admin') {
            batch.update(doc(db, 'traineeProfiles', profileDocId), {
              currentNutritionPlanId: planId,
              updatedAt: now,
              updatedBy: actor.user.id,
            });
          }
          if (!prevAssigned.includes(authId)) {
            const notifRef = doc(collection(db, 'notifications'));
            batch.set(notifRef, {
              id: notifRef.id,
              userId: authId,
              title: 'Nutrition plan assigned',
              message: `You were assigned "${existing.name}".`,
              type: 'info',
              isRead: false,
              createdAt: now,
              link: '/trainee/nutrition',
            });
          }
        }
        if (actor.user.role === 'admin') {
          for (const oldTid of prevAssigned) {
            if (!canonicalIds.includes(oldTid) && !assignedProfileDocIds.has(oldTid)) {
              const oldSnap = await getDoc(doc(db, 'traineeProfiles', oldTid));
              if (oldSnap.exists()) {
                batch.update(doc(db, 'traineeProfiles', oldSnap.id), {
                  currentNutritionPlanId: null,
                  updatedAt: now,
                  updatedBy: actor.user.id,
                });
              }
            }
          }
        }
      }

      await batch.commit();
      return { ...existing, assignedTraineeIds: canonicalIds, updatedAt: now };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to assign nutrition plan.');
    }
  },

  async setApprovalStatus(
    planId: string,
    approvalStatus: ApprovalStatus,
    professionalCredentials?: string
  ): Promise<NutritionPlan> {
    try {
      const db = getFirebaseDb();
      const statusForFn =
        approvalStatus === 'revision_requested' ? 'revision_requested' : 'approved';

      if (USE_CLOUD_FUNCTIONS) {
        const functions = getFirebaseFunctions();
        const approveFn = httpsCallable<
          {
            planId: string;
            approvalStatus: 'approved' | 'revision_requested';
            professionalCredentials?: string;
          },
          unknown
        >(functions, 'approveNutritionPlan');
        await approveFn({
          planId,
          approvalStatus: statusForFn,
          professionalCredentials,
        });
        const snap = await getDoc(doc(db, 'nutritionPlans', planId));
        return { ...(snap.data() as NutritionPlan), id: snap.id };
      }

      const actor = await resolveCurrentFirebaseUser();
      if (
        !actor ||
        (actor.user.role !== 'admin' && actor.user.role !== 'nutrition_professional')
      ) {
        throw new Error('Only administrators or nutrition professionals can approve nutrition plans.');
      }

      const planRef = doc(db, 'nutritionPlans', planId);
      const snap = await getDoc(planRef);
      if (!snap.exists()) throw new Error('Nutrition plan not found.');
      const existing = snap.data() as NutritionPlan;
      const now = new Date().toISOString();
      const rawAssigned = Array.from(new Set((existing.assignedTraineeIds ?? []).filter(Boolean)));
      const canonicalAssigned: string[] = [];
      const seenAssigned = new Set<string>();
      const profileDocIdsToSync: string[] = [];
      if (statusForFn === 'approved' && actor.user.role === 'admin') {
        for (const tid of rawAssigned) {
          const traineeSnap = await getDoc(doc(db, 'traineeProfiles', tid));
          if (traineeSnap.exists()) {
            const profile = traineeSnap.data() as Trainee;
            const authId = traineeSnap.id || profile?.uid || tid;
            if (!seenAssigned.has(authId)) {
              seenAssigned.add(authId);
              canonicalAssigned.push(authId);
              profileDocIdsToSync.push(traineeSnap.id);
            }
          } else if (!seenAssigned.has(tid)) {
            seenAssigned.add(tid);
            canonicalAssigned.push(tid);
          }
        }
      } else {
        canonicalAssigned.push(...rawAssigned);
      }

      const batch = writeBatch(db);
      batch.update(planRef, {
        approvalStatus: statusForFn,
        approvedByProfessional: statusForFn === 'approved' ? actor.user.name : null,
        professionalCredentials:
          statusForFn === 'approved'
            ? professionalCredentials ??
              (actor.user.role === 'nutrition_professional'
                ? 'Licensed Nutrition Professional'
                : 'Administrator Sign-Off')
            : null,
        approvedAt: statusForFn === 'approved' ? now : null,
        ...(statusForFn === 'approved' ? { assignedTraineeIds: canonicalAssigned } : {}),
        updatedAt: now,
        updatedBy: actor.user.id,
      });

      if (statusForFn === 'approved') {
        for (const docId of profileDocIdsToSync) {
          batch.update(doc(db, 'traineeProfiles', docId), {
            currentNutritionPlanId: planId,
            updatedAt: now,
            updatedBy: actor.user.id,
          });
        }
        for (const tid of canonicalAssigned) {
          const notifRef = doc(collection(db, 'notifications'));
          batch.set(notifRef, {
            id: notifRef.id,
            userId: tid,
            title: 'Nutrition plan approved',
            message: `"${existing.name}" has been approved and is ready to view.`,
            type: 'success',
            isRead: false,
            createdAt: now,
            link: '/trainee/nutrition',
          });
        }
      }

      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'NUTRITION_PLAN_APPROVAL',
        actorUid: actor.user.id,
        actorRole: actor.user.role,
        targetCollection: 'nutritionPlans',
        targetId: planId,
        summary: `Nutrition plan status changed to ${statusForFn}.`,
        metadata: {
          approvalStatus: statusForFn,
          assignedCount: canonicalAssigned.length,
        },
        createdAt: now,
      });

      if (existing.createdById) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: existing.createdById,
          title: `Nutrition plan ${statusForFn === 'approved' ? 'approved' : 'needs revision'}`,
          message: `"${existing.name}" was reviewed by ${actor.user.name}.`,
          type: statusForFn === 'approved' ? 'success' : 'warning',
          isRead: false,
          createdAt: now,
          link: '/nutrition-plans',
        });
      }

      await batch.commit();
      const updatedSnap = await getDoc(planRef);
      return { ...(updatedSnap.data() as NutritionPlan), id: updatedSnap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to approve nutrition plan.');
    }
  },
};

// ---------------------------------------------------------------------------
// Schedules, Workout Logs & Meal Logs
// ---------------------------------------------------------------------------

export const firebaseScheduleService = {
  async list(role?: UserRole, uid?: string): Promise<WorkoutSchedule[]> {
    try {
      const constraints: QueryConstraint[] = [];
      if (role === 'trainer' && uid) {
        constraints.push(where('trainerId', '==', uid));
      } else if (role === 'trainee' && uid) {
        constraints.push(where('traineeId', '==', uid));
      }
      // Sort client-side to avoid requiring composite index (traineeId/trainerId + date) on fresh deployments.
      const res = await fetchCollection<WorkoutSchedule>('workoutSchedules', constraints, 500);
      return [...res.items].sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
      );
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch workout schedules.');
    }
  },

  subscribe(
    role: UserRole | undefined,
    uid: string | undefined,
    onData: (schedules: WorkoutSchedule[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    const db = getFirebaseDb();
    const constraints: QueryConstraint[] = [];
    if (role === 'trainer' && uid) {
      constraints.push(where('trainerId', '==', uid));
    } else if (role === 'trainee' && uid) {
      constraints.push(where('traineeId', '==', uid));
    }
    // Sort client-side to stay resilient if composite indexes are still building or undeployed.
    const q = query(collection(db, 'workoutSchedules'), ...constraints, limit(500));
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            ...(d.data() as WorkoutSchedule),
            id: d.id,
          }))
          .sort((a, b) =>
            `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
          );
        onData(items);
      },
      (err) => {
        onError?.(formatFirebaseError(err, 'Failed to sync workout schedules.'));
      }
    );
  },

  async create(input: Omit<WorkoutSchedule, 'id'>, actorUid?: string): Promise<WorkoutSchedule> {
    try {
      const slot = validateScheduleSlot({
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
      });
      if (!slot.valid) {
        throw new Error(slot.error || 'Invalid workout schedule time slot.');
      }

      if (input.status !== 'scheduled') {
        throw new Error(
          'A newly scheduled future session must start with status Scheduled. Attendance status is derived from trainee actions and schedule time.'
        );
      }

      if (USE_CLOUD_FUNCTIONS) {
        const functions = getFirebaseFunctions();
        const scheduleFn = httpsCallable<Record<string, unknown>, WorkoutSchedule>(
          functions,
          'scheduleWorkoutSession'
        );
        const res = await scheduleFn({
          ...input,
          startAtMs: slot.startAtMs,
          endAtMs: slot.endAtMs,
          timeZone: slot.timeZone,
        });
        return res.data;
      }

      const db = getFirebaseDb();
      const actor = await resolveCurrentFirebaseUser();
      const uid = actorUid ?? actor?.user.id;
      const actorRole = actor?.user.role ?? 'trainer';
      const traineeSnap = input.traineeId
        ? await getDoc(doc(db, 'traineeProfiles', input.traineeId))
        : null;
      const traineeProfile = traineeSnap?.exists()
        ? (traineeSnap.data() as Trainee)
        : undefined;
      const canonicalTraineeId = traineeSnap?.id || traineeProfile?.uid || input.traineeId;
      const normalizedTraineeEmail =
        traineeProfile?.email?.trim().toLowerCase() ??
        input.traineeEmail?.trim().toLowerCase();
      const ref = doc(collection(db, 'workoutSchedules'));
      const now = new Date().toISOString();
      const payload: WorkoutSchedule = stripUndefinedDeep({
        ...input,
        id: ref.id,
        traineeId: canonicalTraineeId,
        ...(normalizedTraineeEmail ? { traineeEmail: normalizedTraineeEmail } : {}),
        traineeName: traineeProfile?.name ?? input.traineeName,
        startAtMs: slot.startAtMs,
        endAtMs: slot.endAtMs,
        timeZone: slot.timeZone,
        statusUpdatedAt: now,
        statusUpdatedBy: uid,
        createdAt: now,
        updatedAt: now,
        createdBy: uid,
        updatedBy: uid,
      });

      const batch = writeBatch(db);
      batch.set(ref, payload);
      if (canonicalTraineeId) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: canonicalTraineeId,
          title: 'New workout scheduled',
          message: `${input.trainerName} scheduled "${input.sessionTitle}" on ${input.date} (${formatTimeRange12Hour(input.startTime, input.endTime)}).`,
          type: 'info',
          isRead: false,
          createdAt: now,
          link: '/schedule',
        });
      }
      if (uid && (actorRole === 'admin' || actorRole === 'trainer')) {
        const auditRef = doc(collection(db, 'auditLogs'));
        batch.set(auditRef, {
          id: auditRef.id,
          action: 'SCHEDULE_CREATED',
          actorUid: uid,
          actorRole,
          targetCollection: 'workoutSchedules',
          targetId: ref.id,
          summary: `Scheduled "${input.sessionTitle}" on ${input.date} (${formatTimeRange12Hour(input.startTime, input.endTime)} ${slot.timeZone}).`,
          metadata: { traineeId: canonicalTraineeId, trainerId: input.trainerId },
          createdAt: now,
        });
      }
      await batch.commit();
      return payload;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to create workout session.');
    }
  },

  async update(
    id: string,
    updates: Partial<WorkoutSchedule>,
    actorUid?: string
  ): Promise<WorkoutSchedule> {
    try {
      const db = getFirebaseDb();
      const schedRef = doc(db, 'workoutSchedules', id);
      const existingSnap = await getDoc(schedRef);
      if (!existingSnap.exists()) {
        throw new Error('Workout session not found.');
      }
      const existing = existingSnap.data() as WorkoutSchedule;

      const timingChanged =
        (updates.date !== undefined && updates.date !== existing.date) ||
        (updates.startTime !== undefined && updates.startTime !== existing.startTime) ||
        (updates.endTime !== undefined && updates.endTime !== existing.endTime);

      const nextDate = updates.date ?? existing.date;
      const nextStartTime = updates.startTime ?? existing.startTime;
      const nextEndTime = updates.endTime ?? existing.endTime;

      let timingPatch: Partial<WorkoutSchedule> = {};
      if (timingChanged) {
        const slot = validateScheduleSlot({
          date: nextDate,
          startTime: nextStartTime,
          endTime: nextEndTime,
          allowPastSlot: false,
        });
        if (!slot.valid) {
          throw new Error(slot.error || 'Invalid workout schedule time slot.');
        }
        timingPatch = {
          startAtMs: slot.startAtMs,
          endAtMs: slot.endAtMs,
          timeZone: slot.timeZone,
        };
      }

      const now = new Date().toISOString();
      const actor = await resolveCurrentFirebaseUser();
      const uid = actorUid ?? actor?.user.id;
      const actorRole = actor?.user.role ?? 'trainer';
      const statusChanged =
        updates.status !== undefined && updates.status !== existing.status;
      const reasonChanged =
        updates.statusTransitionReason !== undefined &&
        updates.statusTransitionReason !== existing.statusTransitionReason;
      const attendanceTimestampChanged =
        (updates.startedAt !== undefined && updates.startedAt !== existing.startedAt) ||
        (updates.completedAt !== undefined && updates.completedAt !== existing.completedAt) ||
        (updates.excusedAt !== undefined && updates.excusedAt !== existing.excusedAt) ||
        (updates.missedAt !== undefined && updates.missedAt !== existing.missedAt);
      const recordStatusAudit = statusChanged || reasonChanged;
      const nextStatus = updates.status ?? existing.status;

      if (actorRole === 'trainer' && (statusChanged || reasonChanged || attendanceTimestampChanged)) {
        throw new Error(
          'Trainers cannot manually change session status. Status is derived automatically from trainee actions and scheduled end time.'
        );
      }

      if (actorRole !== 'admin' && actorRole !== 'trainer') {
        throw new Error(
          'Use the Start Workout, Complete Workout, or Request Excuse action to update attendance status.'
        );
      }

      if (statusChanged && updates.status) {
        const candidateSchedule = {
          date: nextDate,
          startTime: nextStartTime,
          endTime: nextEndTime,
          startAtMs: timingPatch.startAtMs ?? existing.startAtMs,
          endAtMs: timingPatch.endAtMs ?? existing.endAtMs,
        };
        const transition = validateStatusTransition(
          candidateSchedule,
          updates.status,
          Date.now()
        );
        if (!transition.valid) {
          throw new Error(transition.error || 'This status update is not allowed at this time.');
        }
      }

      const sanitizedUpdates: Partial<WorkoutSchedule> =
        actorRole === 'trainer'
          ? { ...updates }
          : updates;
      if (actorRole === 'trainer') {
        delete sanitizedUpdates.status;
        delete sanitizedUpdates.startedAt;
        delete sanitizedUpdates.completedAt;
        delete sanitizedUpdates.excusedAt;
        delete sanitizedUpdates.missedAt;
        delete sanitizedUpdates.statusUpdatedAt;
        delete sanitizedUpdates.statusUpdatedBy;
        delete sanitizedUpdates.statusTransitionReason;
        delete sanitizedUpdates.trainerId;
        delete sanitizedUpdates.traineeId;
      }

      const statusTimestamps: Partial<WorkoutSchedule> =
        actorRole === 'admin' && recordStatusAudit
          ? {
              statusUpdatedAt: now,
              statusUpdatedBy: uid,
              ...(statusChanged && nextStatus === 'completed' ? { completedAt: now } : {}),
              ...(statusChanged && nextStatus === 'excused' ? { excusedAt: now } : {}),
              ...(statusChanged && nextStatus === 'missed' ? { missedAt: now } : {}),
            }
          : {};

      const batch = writeBatch(db);
      batch.update(
        schedRef,
        stripUndefinedDeep({
          ...sanitizedUpdates,
          ...timingPatch,
          ...statusTimestamps,
          updatedAt: now,
          ...(uid ? { updatedBy: uid } : {}),
        })
      );

      if (actorRole === 'admin' && recordStatusAudit && uid) {
        const auditRef = doc(collection(db, 'auditLogs'));
        batch.set(
          auditRef,
          stripUndefinedDeep({
            id: auditRef.id,
            action: 'SCHEDULE_STATUS_UPDATED',
            actorUid: uid,
            actorRole,
            targetCollection: 'workoutSchedules',
            targetId: id,
            summary: `Updated session "${existing.sessionTitle}" from ${existing.status} to ${nextStatus}${updates.statusTransitionReason ? ` (${updates.statusTransitionReason})` : ''}.`,
            metadata: {
              previousStatus: existing.status,
              newStatus: nextStatus,
              traineeId: existing.traineeId,
            },
            createdAt: now,
          })
        );
      }

      await batch.commit();
      const snap = await getDoc(schedRef);
      return { ...(snap.data() as WorkoutSchedule), id: snap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update workout session.');
    }
  },

  async syncExpiredSchedules(
    schedules: WorkoutSchedule[],
    logs: WorkoutLog[],
    actorUid: string,
    actorRole: UserRole
  ): Promise<WorkoutSchedule[]> {
    if (actorRole !== 'admin' && actorRole !== 'trainer') {
      return schedules;
    }

    const nowMs = Date.now();
    const expired = schedules.filter((s) => {
      if (actorRole === 'trainer' && s.trainerId !== actorUid) return false;
      return resolveEffectiveScheduleStatus(s, logs, nowMs, schedules).needsAutoMissPersistence;
    });

    if (expired.length === 0) {
      return schedules;
    }

    try {
      const db = getFirebaseDb();
      const nowIso = new Date(nowMs).toISOString();
      const reason = 'Automated transition: scheduled end time passed without completion or excuse.';
      const batch = writeBatch(db);
      const updatedIds = new Set<string>();

      for (const s of expired.slice(0, 200)) {
        updatedIds.add(s.id);
        batch.update(doc(db, 'workoutSchedules', s.id), {
          status: 'missed',
          missedAt: nowIso,
          statusUpdatedAt: nowIso,
          statusUpdatedBy: actorUid,
          statusTransitionReason: reason,
          updatedAt: nowIso,
          updatedBy: actorUid,
        });
        const auditRef = doc(collection(db, 'auditLogs'));
        batch.set(auditRef, {
          id: auditRef.id,
          action: 'SCHEDULE_AUTO_MISSED',
          actorUid,
          actorRole,
          targetCollection: 'workoutSchedules',
          targetId: s.id,
          summary: `Auto-marked "${s.sessionTitle}" (${s.date} ${formatTimeRange12Hour(s.startTime, s.endTime)}) as missed.`,
          metadata: { traineeId: s.traineeId, trainerId: s.trainerId },
          createdAt: nowIso,
        });
      }

      await batch.commit();
      return schedules.map((s) =>
        updatedIds.has(s.id)
          ? {
              ...s,
              status: 'missed',
              missedAt: nowIso,
              statusUpdatedAt: nowIso,
              statusUpdatedBy: actorUid,
              statusTransitionReason: reason,
              updatedAt: nowIso,
              updatedBy: actorUid,
            }
          : s
      );
    } catch {
      return schedules;
    }
  },

  async startWorkout(
    id: string,
    logs: WorkoutLog[] = [],
    allSchedules?: WorkoutSchedule[],
    actorUid?: string
  ): Promise<WorkoutSchedule> {
    try {
      const db = getFirebaseDb();
      const actor = await resolveCurrentFirebaseUser();
      const uid = actorUid ?? actor?.user.id;
      const actorRole = actor?.user.role ?? 'trainee';
      if (!uid) {
        throw new Error('Authentication required. Please sign in.');
      }

      const schedRef = doc(db, 'workoutSchedules', id);
      const snap = await getDoc(schedRef);
      if (!snap.exists()) {
        throw new Error('Workout session not found.');
      }
      const existing = { ...(snap.data() as WorkoutSchedule), id: snap.id };
      if (actorRole === 'trainee' && existing.traineeId !== uid) {
        throw new Error('You can only start your own assigned workout session.');
      }

      const check = validateTraineeWorkoutStart(
        existing,
        logs,
        Date.now(),
        allSchedules
      );
      if (!check.valid) {
        throw new Error(check.error || 'This workout cannot be started right now.');
      }

      const now = new Date().toISOString();
      const reason = 'Workout started by trainee';
      const batch = writeBatch(db);
      batch.update(schedRef, {
        status: 'in_progress',
        startedAt: now,
        statusUpdatedAt: now,
        statusUpdatedBy: uid,
        statusTransitionReason: reason,
        updatedAt: now,
        updatedBy: uid,
      });

      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'SCHEDULE_WORKOUT_STARTED',
        actorUid: uid,
        actorRole,
        targetCollection: 'workoutSchedules',
        targetId: id,
        summary: `${existing.traineeName} started "${existing.sessionTitle}" (${existing.date}).`,
        metadata: {
          traineeId: existing.traineeId,
          trainerId: existing.trainerId,
          startedAt: now,
        },
        createdAt: now,
      });

      if (existing.trainerId && existing.trainerId !== uid) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: existing.trainerId,
          title: 'Workout started',
          message: `${existing.traineeName} started "${existing.sessionTitle}".`,
          type: 'info',
          isRead: false,
          createdAt: now,
          link: '/schedule',
        });
      }

      await batch.commit();
      return {
        ...existing,
        status: 'in_progress',
        startedAt: now,
        statusUpdatedAt: now,
        statusUpdatedBy: uid,
        statusTransitionReason: reason,
        updatedAt: now,
        updatedBy: uid,
      };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to start workout.');
    }
  },

  async completeWorkout(
    id: string,
    logs: WorkoutLog[] = [],
    allSchedules?: WorkoutSchedule[],
    actorUid?: string
  ): Promise<WorkoutSchedule> {
    try {
      const db = getFirebaseDb();
      const actor = await resolveCurrentFirebaseUser();
      const uid = actorUid ?? actor?.user.id;
      const actorRole = actor?.user.role ?? 'trainee';
      if (!uid) {
        throw new Error('Authentication required. Please sign in.');
      }

      const schedRef = doc(db, 'workoutSchedules', id);
      const snap = await getDoc(schedRef);
      if (!snap.exists()) {
        throw new Error('Workout session not found.');
      }
      const existing = { ...(snap.data() as WorkoutSchedule), id: snap.id };
      if (actorRole === 'trainee' && existing.traineeId !== uid) {
        throw new Error('You can only complete your own assigned workout session.');
      }

      const check = validateTraineeWorkoutComplete(
        existing,
        logs,
        Date.now(),
        allSchedules
      );
      if (!check.valid) {
        throw new Error(check.error || 'This workout cannot be completed right now.');
      }

      const now = new Date().toISOString();
      const reason = 'Workout completed by trainee';
      const batch = writeBatch(db);
      batch.update(schedRef, {
        status: 'completed',
        completedAt: now,
        statusUpdatedAt: now,
        statusUpdatedBy: uid,
        statusTransitionReason: reason,
        updatedAt: now,
        updatedBy: uid,
      });

      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'SCHEDULE_WORKOUT_COMPLETED',
        actorUid: uid,
        actorRole,
        targetCollection: 'workoutSchedules',
        targetId: id,
        summary: `${existing.traineeName} completed "${existing.sessionTitle}" (${existing.date}).`,
        metadata: {
          traineeId: existing.traineeId,
          trainerId: existing.trainerId,
          completedAt: now,
        },
        createdAt: now,
      });

      if (existing.trainerId && existing.trainerId !== uid) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: existing.trainerId,
          title: 'Workout completed',
          message: `${existing.traineeName} completed "${existing.sessionTitle}".`,
          type: 'success',
          isRead: false,
          createdAt: now,
          link: '/schedule',
        });
      }

      await batch.commit();
      return {
        ...existing,
        status: 'completed',
        completedAt: now,
        statusUpdatedAt: now,
        statusUpdatedBy: uid,
        statusTransitionReason: reason,
        updatedAt: now,
        updatedBy: uid,
      };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to complete workout.');
    }
  },

  async submitExcuse(
    id: string,
    reason: string,
    logs: WorkoutLog[] = [],
    allSchedules?: WorkoutSchedule[],
    actorUid?: string
  ): Promise<WorkoutSchedule> {
    try {
      const db = getFirebaseDb();
      const actor = await resolveCurrentFirebaseUser();
      const uid = actorUid ?? actor?.user.id;
      const actorRole = actor?.user.role;
      if (!uid) {
        throw new Error('Authentication required. Please sign in.');
      }
      if (actorRole !== 'trainee') {
        throw new Error('Only the assigned trainee can submit an excuse request.');
      }

      const schedRef = doc(db, 'workoutSchedules', id);
      const snap = await getDoc(schedRef);
      if (!snap.exists()) {
        throw new Error('Workout session not found.');
      }
      const existing = { ...(snap.data() as WorkoutSchedule), id: snap.id };
      if (existing.traineeId !== uid) {
        throw new Error('You can only request an excuse for your own assigned workout session.');
      }

      const check = validateTraineeExcuseRequest(
        existing,
        logs,
        Date.now(),
        allSchedules,
        reason
      );
      if (!check.valid) {
        throw new Error(check.error || 'Cannot submit an excuse for this session.');
      }

      const trimmedReason = reason.trim();
      const now = new Date().toISOString();
      const batch = writeBatch(db);
      batch.update(schedRef, {
        status: 'excused',
        excusedAt: now,
        statusUpdatedAt: now,
        statusUpdatedBy: uid,
        statusTransitionReason: trimmedReason,
        updatedAt: now,
        updatedBy: uid,
      });

      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'SCHEDULE_EXCUSE_SUBMITTED',
        actorUid: uid,
        actorRole: 'trainee',
        targetCollection: 'workoutSchedules',
        targetId: id,
        summary: `${existing.traineeName} submitted an excuse for "${existing.sessionTitle}" (${existing.date}): ${trimmedReason}`,
        metadata: {
          traineeId: existing.traineeId,
          trainerId: existing.trainerId,
          excusedAt: now,
        },
        createdAt: now,
      });

      if (existing.trainerId && existing.trainerId !== uid) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: existing.trainerId,
          title: 'Excuse submitted',
          message: `${existing.traineeName} excused "${existing.sessionTitle}": ${trimmedReason}`,
          type: 'warning',
          isRead: false,
          createdAt: now,
          link: '/schedule',
        });
      }

      await batch.commit();
      return {
        ...existing,
        status: 'excused',
        excusedAt: now,
        statusUpdatedAt: now,
        statusUpdatedBy: uid,
        statusTransitionReason: trimmedReason,
        updatedAt: now,
        updatedBy: uid,
      };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to submit excuse request.');
    }
  },
};

export const firebaseWorkoutLogService = {
  async list(role?: UserRole, uid?: string): Promise<WorkoutLog[]> {
    try {
      const constraints: QueryConstraint[] = [];
      if (role === 'trainer' && uid) {
        constraints.push(where('trainerId', '==', uid));
      } else if (role === 'trainee' && uid) {
        constraints.push(where('traineeId', '==', uid));
      }
      // Sort client-side to avoid hard composite-index dependency on fresh deployments.
      const res = await fetchCollection<WorkoutLog>('workoutLogs', constraints, 100);
      return [...res.items].sort((a, b) => b.workoutDate.localeCompare(a.workoutDate));
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch workout logs.');
    }
  },

  subscribe(
    role: UserRole | undefined,
    uid: string | undefined,
    onData: (logs: WorkoutLog[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    const db = getFirebaseDb();
    const constraints: QueryConstraint[] = [];
    if (role === 'trainer' && uid) {
      constraints.push(where('trainerId', '==', uid));
    } else if (role === 'trainee' && uid) {
      constraints.push(where('traineeId', '==', uid));
    }
    const q = query(collection(db, 'workoutLogs'), ...constraints, limit(100));
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            ...(d.data() as WorkoutLog),
            id: d.id,
          }))
          .sort((a, b) => b.workoutDate.localeCompare(a.workoutDate));
        onData(items);
      },
      (err) => {
        onError?.(formatFirebaseError(err, 'Failed to sync workout logs.'));
      }
    );
  },

  async create(input: Omit<WorkoutLog, 'id' | 'updatedAt'>, actorUid?: string): Promise<WorkoutLog> {
    try {
      const db = getFirebaseDb();
      const ref = doc(collection(db, 'workoutLogs'));
      const now = new Date().toISOString();
      const payload: WorkoutLog = stripUndefinedDeep({
        ...input,
        id: ref.id,
        createdAt: now,
        updatedAt: now,
        createdBy: actorUid,
        updatedBy: actorUid,
      });
      const batch = writeBatch(db);
      batch.set(ref, payload);
      if (!USE_CLOUD_FUNCTIONS && input.trainerId) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: input.trainerId,
          title: 'Workout log submitted',
          message: `${input.traineeName} logged ${input.workoutPlanName} (${input.status}).`,
          type: input.status === 'missed' ? 'warning' : 'info',
          isRead: false,
          createdAt: now,
          link: '/workout-logs',
        });
      }
      await batch.commit();
      return payload;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to record workout log.');
    }
  },

  async update(id: string, updates: Partial<WorkoutLog>, actorUid?: string): Promise<WorkoutLog> {
    try {
      const db = getFirebaseDb();
      await updateDoc(
        doc(db, 'workoutLogs', id),
        stripUndefinedDeep({
          ...updates,
          updatedAt: new Date().toISOString(),
          ...(actorUid ? { updatedBy: actorUid } : {}),
        })
      );
      const snap = await getDoc(doc(db, 'workoutLogs', id));
      return { ...(snap.data() as WorkoutLog), id: snap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update workout log.');
    }
  },
};

export const firebaseMealLogService = {
  async list(traineeId?: string, allowedTraineeIds?: string[]): Promise<MealLog[]> {
    try {
      if (traineeId) {
        const res = await fetchCollection<MealLog>(
          'mealLogs',
          [where('traineeId', '==', traineeId)],
          100
        );
        return [...res.items].sort((a, b) => b.mealDate.localeCompare(a.mealDate));
      }
      if (allowedTraineeIds) {
        if (allowedTraineeIds.length === 0) return [];
        const batches = await Promise.all(
          allowedTraineeIds.map((tid) =>
            fetchCollection<MealLog>('mealLogs', [where('traineeId', '==', tid)], 50)
          )
        );
        return batches
          .flatMap((b) => b.items)
          .sort((a, b) => b.mealDate.localeCompare(a.mealDate));
      }
      const res = await fetchCollection<MealLog>('mealLogs', [], 100);
      return [...res.items].sort((a, b) => b.mealDate.localeCompare(a.mealDate));
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch meal logs.');
    }
  },

  subscribe(
    role: UserRole | undefined,
    uid: string | undefined,
    onData: (logs: MealLog[]) => void,
    onError?: (err: Error) => void,
    allowedTraineeIds?: string[]
  ): () => void {
    const db = getFirebaseDb();
    if (role === 'trainer' && (!allowedTraineeIds || allowedTraineeIds.length === 0)) {
      return () => {};
    }
    const constraints: QueryConstraint[] = [];
    if (role === 'trainee' && uid) {
      constraints.push(where('traineeId', '==', uid));
    } else if (role === 'trainer' && allowedTraineeIds && allowedTraineeIds.length > 0) {
      constraints.push(where('traineeId', 'in', allowedTraineeIds.slice(0, 30)));
    }
    const q = query(collection(db, 'mealLogs'), ...constraints, limit(100));
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            ...(d.data() as MealLog),
            id: d.id,
          }))
          .sort((a, b) => b.mealDate.localeCompare(a.mealDate));
        onData(items);
      },
      (err) => {
        onError?.(formatFirebaseError(err, 'Failed to sync meal logs.'));
      }
    );
  },

  async create(
    input: Omit<MealLog, 'id' | 'createdAt' | 'updatedAt'>,
    actorUid?: string
  ): Promise<MealLog> {
    try {
      const db = getFirebaseDb();
      const ref = doc(collection(db, 'mealLogs'));
      const now = new Date().toISOString();
      const payload: MealLog = stripUndefinedDeep({
        ...input,
        id: ref.id,
        createdAt: now,
        updatedAt: now,
        createdBy: actorUid,
        updatedBy: actorUid,
      });
      await setDoc(ref, payload);
      return payload;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to save meal log.');
    }
  },
};

// ---------------------------------------------------------------------------
// Body Measurements (Atomic Batch Sync with Trainee Profile)
// ---------------------------------------------------------------------------

export const firebaseMeasurementService = {
  async list(traineeId?: string, allowedTraineeIds?: string[]): Promise<BodyMeasurement[]> {
    try {
      if (traineeId) {
        const res = await fetchCollection<BodyMeasurement>(
          'bodyMeasurements',
          [where('traineeId', '==', traineeId)],
          100
        );
        return [...res.items].sort((a, b) =>
          b.measurementDate.localeCompare(a.measurementDate)
        );
      }
      if (allowedTraineeIds) {
        if (allowedTraineeIds.length === 0) return [];
        const batches = await Promise.all(
          allowedTraineeIds.map((tid) =>
            fetchCollection<BodyMeasurement>(
              'bodyMeasurements',
              [where('traineeId', '==', tid)],
              50
            )
          )
        );
        return batches
          .flatMap((b) => b.items)
          .sort((a, b) => b.measurementDate.localeCompare(a.measurementDate));
      }
      const res = await fetchCollection<BodyMeasurement>('bodyMeasurements', [], 100);
      return [...res.items].sort((a, b) =>
        b.measurementDate.localeCompare(a.measurementDate)
      );
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch body measurements.');
    }
  },

  async create(
    input: Omit<BodyMeasurement, 'id' | 'bmi'>,
    actorUid?: string
  ): Promise<BodyMeasurement> {
    try {
      const db = getFirebaseDb();
      const ref = doc(collection(db, 'bodyMeasurements'));
      const bmi = calculateBmi(input.weightKg, input.heightCm);
      const now = new Date().toISOString();

      const payload: BodyMeasurement = stripUndefinedDeep({
        ...input,
        id: ref.id,
        bmi,
        createdAt: now,
        updatedAt: now,
        createdBy: actorUid,
        updatedBy: actorUid,
      });

      const batch = writeBatch(db);
      batch.set(ref, payload);
      batch.update(doc(db, 'traineeProfiles', input.traineeId), {
        currentWeightKg: input.weightKg,
        heightCm: input.heightCm,
        updatedAt: now,
        ...(actorUid ? { updatedBy: actorUid } : {}),
      });
      await batch.commit();
      return payload;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to save body measurement.');
    }
  },

  async update(
    id: string,
    updates: Partial<BodyMeasurement>,
    actorUid?: string
  ): Promise<BodyMeasurement> {
    try {
      const db = getFirebaseDb();
      const ref = doc(db, 'bodyMeasurements', id);
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Measurement record not found.');
      const existing = snap.data() as BodyMeasurement;
      const merged: BodyMeasurement = {
        ...existing,
        ...updates,
        updatedAt: new Date().toISOString(),
        ...(actorUid ? { updatedBy: actorUid } : {}),
      };
      merged.bmi = calculateBmi(merged.weightKg, merged.heightCm);

      await updateDoc(
        ref,
        stripUndefinedDeep({
          ...updates,
          bmi: merged.bmi,
          updatedAt: merged.updatedAt,
          ...(actorUid ? { updatedBy: actorUid } : {}),
        })
      );
      return merged;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to update body measurement.');
    }
  },
};

// ---------------------------------------------------------------------------
// Feedback & Follow-Up
// ---------------------------------------------------------------------------

export const firebaseFeedbackService = {
  async list(role?: UserRole, uid?: string): Promise<ProgressFeedback[]> {
    try {
      const constraints: QueryConstraint[] = [];
      if (role === 'trainer' && uid) {
        constraints.push(where('trainerId', '==', uid));
      } else if (role === 'trainee' && uid) {
        constraints.push(where('traineeId', '==', uid));
      }
      // Sort client-side so trainee dashboard Promise.all never fails on undeployed composite indexes.
      const res = await fetchCollection<ProgressFeedback>('progressFeedback', constraints, 100);
      return [...res.items].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch feedback records.');
    }
  },

  async create(
    input: Omit<ProgressFeedback, 'id' | 'submittedAt' | 'followUpHistory'>,
    authorName: string,
    authorRole: UserRole,
    actorUid?: string
  ): Promise<ProgressFeedback> {
    try {
      const db = getFirebaseDb();
      const ref = doc(collection(db, 'progressFeedback'));
      const now = new Date().toISOString();
      const payload: ProgressFeedback = stripUndefinedDeep({
        ...input,
        id: ref.id,
        submittedAt: now,
        createdAt: now,
        updatedAt: now,
        createdBy: actorUid,
        updatedBy: actorUid,
        followUpHistory: [
          {
            id: `fu-${Date.now()}`,
            feedbackId: ref.id,
            actionTaken: 'Initial feedback and follow-up record created.',
            performedBy: authorName,
            performedByRole: authorRole,
            recordedAt: now,
            nextFollowUpDate: input.followUpDate,
          },
        ],
      });
      const batch = writeBatch(db);
      batch.set(ref, payload);
      if (!USE_CLOUD_FUNCTIONS && input.trainerId) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          id: notifRef.id,
          userId: input.trainerId,
          title: 'New trainee feedback submitted',
          message: `${input.traineeName} submitted a check-in requiring follow-up review.`,
          type: 'info',
          isRead: false,
          createdAt: now,
          link: '/feedback',
        });
      }
      await batch.commit();
      return payload;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to submit feedback.');
    }
  },

  async addFollowUpAction(
    feedbackId: string,
    action: {
      trainerComments?: string;
      reviewStatus: ReviewStatus;
      followUpDate?: string;
      notes?: string;
      actionTaken: string;
      performedBy: string;
      performedByRole: UserRole;
    },
    actorUid?: string
  ): Promise<ProgressFeedback> {
    try {
      const db = getFirebaseDb();
      const ref = doc(db, 'progressFeedback', feedbackId);
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Feedback record not found.');
      const existing = snap.data() as ProgressFeedback;
      const now = new Date().toISOString();

      const record: FollowUpRecord = stripUndefinedDeep({
        id: `fu-${Date.now()}`,
        feedbackId,
        actionTaken: action.actionTaken,
        performedBy: action.performedBy,
        performedByRole: action.performedByRole,
        recordedAt: now,
        nextFollowUpDate: action.followUpDate,
      });

      const nextHistory = [...(existing.followUpHistory ?? []), record];
      await updateDoc(
        ref,
        stripUndefinedDeep({
          trainerComments: action.trainerComments ?? existing.trainerComments,
          reviewStatus: action.reviewStatus,
          followUpDate: action.followUpDate ?? existing.followUpDate,
          notes: action.notes ?? existing.notes,
          followUpHistory: nextHistory,
          updatedAt: now,
          ...(actorUid ? { updatedBy: actorUid } : {}),
        })
      );

      const updatedSnap = await getDoc(ref);
      return { ...(updatedSnap.data() as ProgressFeedback), id: updatedSnap.id };
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to record follow-up action.');
    }
  },
};

// ---------------------------------------------------------------------------
// Notifications & Audit Logs
// ---------------------------------------------------------------------------

export const firebaseNotificationService = {
  async list(uid: string): Promise<Notification[]> {
    try {
      const res = await fetchCollection<Notification>(
        'notifications',
        [where('userId', '==', uid), orderBy('createdAt', 'desc')],
        30
      );
      return res.items;
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch notifications.');
    }
  },

  async markAllRead(uid: string): Promise<Notification[]> {
    try {
      const db = getFirebaseDb();
      const items = await this.list(uid);
      const unread = items.filter((n) => !n.isRead);
      if (unread.length === 0) return items;

      const batch = writeBatch(db);
      for (const n of unread) {
        batch.update(doc(db, 'notifications', n.id), { isRead: true });
      }
      await batch.commit();
      return items.map((n) => ({ ...n, isRead: true }));
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to mark notifications read.');
    }
  },
};

export const firebaseAuditService = {
  async list(pageLimit = 50): Promise<AuditLog[]> {
    try {
      const res = await fetchCollection<AuditLog>(
        'auditLogs',
        [orderBy('createdAt', 'desc')],
        pageLimit
      );
      return res.items;
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to load audit logs.');
    }
  },
};

export interface StaffProvisionPayload {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role: 'admin' | 'nutrition_professional';
}

export const firebaseUserAdminService = {
  async listUsers(pageLimit = 100): Promise<User[]> {
    try {
      const res = await fetchCollection<User>('users', [orderBy('createdAt', 'desc')], pageLimit);
      return res.items;
    } catch (err) {
      throw formatFirebaseError(err, 'Failed to fetch user directory.');
    }
  },

  async provisionStaff(input: StaffProvisionPayload): Promise<User> {
    try {
      const db = getFirebaseDb();

      if (USE_CLOUD_FUNCTIONS) {
        const functions = getFirebaseFunctions();
        const provision = httpsCallable<Record<string, unknown>, { uid: string }>(
          functions,
          'provisionUser'
        );
        const res = await provision({
          name: input.name,
          email: input.email,
          phone: input.phone,
          password: input.password,
          role: input.role,
        });
        const snap = await getDoc(doc(db, 'users', res.data.uid));
        if (!snap.exists()) {
          throw new Error('Provisioned user record was not found.');
        }
        return { ...(snap.data() as User), id: snap.id };
      }

      const actor = await resolveCurrentFirebaseUser();
      if (!actor || actor.user.role !== 'admin') {
        throw new Error('Only administrators can provision staff accounts.');
      }

      const uid = await provisionFirebaseAuthAccount(input.email, input.password, input.name);
      const now = new Date().toISOString();
      const userDoc: User = {
        id: uid,
        name: input.name,
        email: input.email.trim(),
        phone: input.phone ?? '',
        role: input.role,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdBy: actor.user.id,
        updatedBy: actor.user.id,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'users', uid), userDoc);
      const auditRef = doc(collection(db, 'auditLogs'));
      batch.set(auditRef, {
        id: auditRef.id,
        action: 'USER_PROVISIONED',
        actorUid: actor.user.id,
        actorRole: actor.user.role,
        targetCollection: 'users',
        targetId: uid,
        summary: `Provisioned ${input.role} account for ${input.name}.`,
        metadata: { assignedRole: input.role },
        createdAt: now,
      });
      await batch.commit();
      return userDoc;
    } catch (err) {
      throw formatFirebaseError(err, 'Unable to provision staff account.');
    }
  },
};
