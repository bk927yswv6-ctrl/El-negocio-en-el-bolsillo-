import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { sanitizeText, SCHEMA_LIMITS } from '../domain/validation';

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function registerWithEmail(params: {
  email: string;
  password: string;
  displayName: string;
}) {
  const email = sanitizeText(params.email, SCHEMA_LIMITS.EMAIL_MAX).toLowerCase();
  const displayName = sanitizeText(params.displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  const credential = await createUserWithEmailAndPassword(auth, email, params.password);
  if (displayName) {
    await updateProfile(credential.user, { displayName });
  }
  await sendEmailVerification(credential.user);
  return credential;
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
}

export async function sendPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export async function resendVerificationEmail(user: User) {
  return sendEmailVerification(user);
}

export async function refreshEmailVerification(user: User): Promise<boolean> {
  await user.reload();
  await user.getIdToken(true);
  return Boolean(auth.currentUser?.emailVerified);
}

export async function logoutUser() {
  return signOut(auth);
}

export async function syncUserProfile(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  const displayName =
    sanitizeText(user.displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX) ||
    sanitizeText(user.email.split('@')[0], SCHEMA_LIMITS.DISPLAY_NAME_MAX) ||
    'Comerciante';
  const email = sanitizeText(user.email, SCHEMA_LIMITS.EMAIL_MAX);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const existing = snap.data();
    if (existing.displayName !== displayName) {
      await updateDoc(ref, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}
