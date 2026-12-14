import { auth, FIREBASE_PROJECT_INFO } from './config';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function parseStructuredFirestoreError(err: unknown): FirestoreErrorInfo | null {
  if (!(err instanceof Error)) return null;
  if (!err.message.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(err.message) as FirestoreErrorInfo;
    if (parsed && typeof parsed.error === 'string' && 'operationType' in parsed) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function getFriendlyErrorMessage(err: unknown): string {
  const structured = parseStructuredFirestoreError(err);
  const rawMessage = structured ? structured.error : err instanceof Error ? err.message : String(err);

  if (rawMessage.includes('Quota exceeded')) {
    return `Se alcanzó el límite diario gratuito de Spark en Firestore. La cuota se restablece a medianoche (hora del Pacífico). Proyecto: ${FIREBASE_PROJECT_INFO.projectId}.`;
  }
  if (rawMessage.includes('Missing or insufficient permissions') || rawMessage.includes('permission-denied')) {
    return 'No tenés permisos suficientes para esta operación o tu correo aún no está verificado.';
  }
  if (rawMessage.includes('the client is offline') || rawMessage.includes('unavailable')) {
    return 'Sin conexión con Firestore. Verificá tu internet e intentá nuevamente.';
  }
  return rawMessage || 'Ocurrió un error inesperado.';
}

export function translateAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'El acceso con correo y contraseña todavía no está habilitado en Firebase Console (Authentication → Sign-in method). Podés ingresar con Google ahora o habilitarlo en tu consola.';
    case 'auth/email-already-in-use':
      return 'Ya existe una cuenta registrada con ese correo electrónico.';
    case 'auth/invalid-email':
      return 'El formato del correo electrónico no es válido.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos seguidos. Esperá unos minutos antes de volver a intentar.';
    case 'auth/popup-closed-by-user':
      return 'Cerraste la ventana de acceso con Google antes de completar el ingreso.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana emergente de Google. Permití popups para este sitio e intentá otra vez.';
    case 'auth/network-request-failed':
      return 'No pudimos conectarnos con Firebase Authentication. Revisá tu conexión.';
    default:
      return error instanceof Error ? error.message : 'No pudimos completar la autenticación.';
  }
}
