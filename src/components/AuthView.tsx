import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { OfflineIndicator } from './PWAInstallButton';
import {
  logoutUser,
  refreshEmailVerification,
  registerWithEmail,
  resendVerificationEmail,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../firebase/authService';
import { translateAuthError } from '../firebase/errors';
import { FIREBASE_PROJECT_INFO } from '../firebase/config';

type AuthMode = 'login' | 'register' | 'reset';

interface AuthViewProps {
  unverifiedUser: User | null;
  onVerificationConfirmed: () => Promise<void>;
}

export const AuthView: React.FC<AuthViewProps> = ({
  unverifiedUser,
  onVerificationConfirmed,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntilMs, setCooldownUntilMs] = useState(0);
  const [cooldownSecondsLeft, setCooldownSecondsLeft] = useState(0);

  useEffect(() => {
    if (!cooldownUntilMs) {
      setCooldownSecondsLeft(0);
      return;
    }
    const tick = () => {
      const remaining = Math.ceil((cooldownUntilMs - Date.now()) / 1000);
      if (remaining <= 0) {
        setCooldownUntilMs(0);
        setCooldownSecondsLeft(0);
      } else {
        setCooldownSecondsLeft(remaining);
      }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [cooldownUntilMs]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleGoogle = async () => {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      setErrorMsg(translateAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Ingresá un correo electrónico válido.');
      return;
    }

    if (mode === 'login' && cooldownUntilMs > Date.now()) {
      setErrorMsg(
        `Por seguridad tras varios intentos fallidos, esperá ${Math.max(1, cooldownSecondsLeft)} segundos antes de reintentar.`
      );
      return;
    }

    if (mode === 'reset') {
      setBusy(true);
      try {
        await sendPasswordReset(cleanEmail);
        setInfoMsg(
          'Te enviamos un enlace para restablecer tu contraseña. Revisá tu bandeja de entrada y correo no deseado.'
        );
      } catch (error) {
        setErrorMsg(translateAuthError(error));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'register') {
      if (!displayName.trim()) {
        setErrorMsg('Ingresá tu nombre o apellido para crear la cuenta.');
        return;
      }
      if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
        setErrorMsg('Para crear la cuenta usá al menos 8 caracteres incluyendo letras y números.');
        return;
      }
    } else if (password.length < 6) {
      setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'register') {
        await registerWithEmail({
          email: cleanEmail,
          password,
          displayName: displayName.trim(),
        });
        setFailedAttempts(0);
        setInfoMsg(
          'Cuenta creada. Revisá tu correo electrónico para verificar tu dirección antes de ingresar.'
        );
      } else {
        await signInWithEmail(cleanEmail, password);
        setFailedAttempts(0);
        setCooldownUntilMs(0);
      }
    } catch (error) {
      if (mode === 'login') {
        const nextFailed = failedAttempts + 1;
        setFailedAttempts(nextFailed);
        if (nextFailed >= 5) {
          const penaltySec = Math.min(120, 30 * (nextFailed - 4));
          setCooldownUntilMs(Date.now() + penaltySec * 1000);
        }
      }
      setErrorMsg(translateAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!unverifiedUser) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const verified = await refreshEmailVerification(unverifiedUser);
      if (verified) {
        await onVerificationConfirmed();
      } else {
        setInfoMsg(
          'Todavía figura pendiente. Abrí el enlace del correo de verificación y volvé a tocar "Ya verifiqué mi correo".'
        );
      }
    } catch (error) {
      setErrorMsg(translateAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (!unverifiedUser) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await resendVerificationEmail(unverifiedUser);
      setInfoMsg('Reenviamos el correo de verificación a tu casilla.');
    } catch (error) {
      setErrorMsg(translateAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  if (unverifiedUser) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm">
          <div className="h-12 w-12 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center">
            <Mail className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            Verificá tu correo electrónico
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Para proteger los datos de tu comercio, necesitamos confirmar que{' '}
            <span className="font-semibold text-slate-900">{unverifiedUser.email}</span> te
            pertenece antes de habilitar la base de datos.
          </p>

          {errorMsg && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              {infoMsg}
            </div>
          )}

          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckVerification}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              {busy ? 'Comprobando...' : 'Ya verifiqué mi correo'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleResend}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              Reenviar correo de verificación
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void logoutUser()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 min-h-[44px] whitespace-nowrap cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Cerrar sesión / usar otra cuenta
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Left Brand / Value Context Panel (compact bar on mobile, full panel on desktop) */}
      <div className="lg:w-[46%] xl:w-[44%] bg-[#1E3A8A] text-white px-5 py-4 sm:px-8 sm:py-5 lg:px-14 lg:py-12 flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-3.5">
            <BrandLogo variant="mark" className="h-12 w-12 lg:h-16 lg:w-16" />
            <div>
              <div className="text-base lg:text-lg font-bold tracking-tight">El Negocio en el Bolsillo</div>
              <div className="text-xs text-blue-200">Gestión comercial móvil · Argentina</div>
            </div>
          </div>

          <h1 className="hidden lg:block mt-8 text-3xl xl:text-4xl font-extrabold tracking-tight leading-tight">
            Controlá tu stock, ventas POS y caja diaria desde el celular o la PC.
          </h1>
          <p className="hidden lg:block mt-4 text-base text-blue-100/90 leading-relaxed max-w-lg">
            Plataforma multiempresa conectada en tiempo real a Cloud Firestore (plan gratuito Spark),
            con punto de venta, cobros combinados, caja por turnos, compras, gastos, reportes, personal
            y modo offline PWA.
          </p>

          <div className="hidden lg:grid mt-8 grid-cols-1 gap-4 max-w-md">
            <div className="flex items-start gap-3 rounded-xl bg-white/10 border border-white/15 p-3.5">
              <ShieldCheck className="h-5 w-5 text-[#38BDF8] shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold">Datos aislados por comercio</div>
                <div className="text-xs text-blue-100/80 mt-0.5">
                  Reglas de seguridad por miembro y rol en cada colección de Firestore.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl bg-white/10 border border-white/15 p-3.5">
              <KeyRound className="h-5 w-5 text-emerald-300 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold">100% compatible con Firebase Spark</div>
                <div className="text-xs text-blue-100/80 mt-0.5">
                  Sin tarjeta vinculada ni funciones pagas obligatorias.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="hidden lg:flex mt-8 pt-6 border-t border-white/15 text-xs text-blue-200 flex-wrap items-center justify-between gap-2">
          <span>Proyecto Firebase: {FIREBASE_PROJECT_INFO.projectId}</span>
          <span>ENB · Plataforma integral de gestión comercial</span>
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8 lg:p-12">
        <div className="w-full max-w-md">
          <OfflineIndicator />
          <div className="w-full rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm">
          {/* Segmented Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition min-h-[44px] whitespace-nowrap cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ingresar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => switchMode('register')}
              className={`rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition min-h-[44px] whitespace-nowrap cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Crear cuenta
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'reset'}
              onClick={() => switchMode('reset')}
              className={`rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition min-h-[44px] whitespace-nowrap cursor-pointer ${
                mode === 'reset'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Recuperar
            </button>
          </div>

          <div className="mt-6">
            <h2 className="text-xl font-bold text-slate-900">
              {mode === 'login' && 'Iniciá sesión en tu comercio'}
              {mode === 'register' && 'Creá tu cuenta comercial'}
              {mode === 'reset' && 'Recuperá tu acceso'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {mode === 'login' && 'Accedé rápido con Google o con tu correo y contraseña.'}
              {mode === 'register' &&
                'Registrate y luego creá o seleccioná el negocio que vas a administrar.'}
              {mode === 'reset' &&
                'Restablecé tu contraseña por correo o revisá las vías seguras para recordar qué cuenta usaste.'}
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 leading-snug"
            >
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 leading-snug"
            >
              {infoMsg}
            </div>
          )}

          {mode !== 'reset' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="mt-5 w-full inline-flex items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 min-h-[46px] whitespace-nowrap cursor-pointer transition"
              >
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.86c2.26-2.08 3.58-5.15 3.58-8.85Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.86-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.28v3.09A12 12 0 0 0 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28V6.63H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.37l3.99-3.09Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.63l3.99 3.09C6.22 6.87 8.87 4.76 12 4.76Z"
                  />
                </svg>
                Continuar con Google
              </button>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-xs font-medium text-slate-400">o con tu correo</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className={mode === 'reset' ? 'mt-5 space-y-4' : 'space-y-4'}>
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nombre completo
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  maxLength={120}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ej: Laura Gómez"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                Correo electrónico
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                maxLength={200}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@tucomercio.com"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
              />
            </div>

            {mode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700">
                    Contraseña
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-semibold text-[#2563eb] hover:underline cursor-pointer"
                    >
                      ¿Olvidaste tu clave o correo?
                    </button>
                  )}
                </div>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-blue-500/20 min-h-[44px]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={busy || (mode === 'login' && cooldownSecondsLeft > 0)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 min-h-[46px] whitespace-nowrap cursor-pointer transition"
            >
              {mode === 'login' && (
                <>
                  <span>
                    {busy
                      ? 'Ingresando...'
                      : cooldownSecondsLeft > 0
                        ? `Reintentar en ${cooldownSecondsLeft}s`
                        : 'Ingresar'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
              {mode === 'register' && (
                <>
                  <UserPlus className="h-4 w-4" />
                  <span>{busy ? 'Creando cuenta...' : 'Crear cuenta'}</span>
                </>
              )}
              {mode === 'reset' && (
                <>
                  <Mail className="h-4 w-4" />
                  <span>{busy ? 'Enviando enlace...' : 'Enviar enlace de recuperación'}</span>
                </>
              )}
            </button>
          </form>

          {mode === 'reset' && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-[#2563eb] shrink-0" />
                <span>¿Olvidaste con qué correo te registraste?</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Por seguridad y privacidad de los comercios, Firebase Authentication no permite buscar correos por nombre, teléfono ni CUIT desde la pantalla de acceso.
              </p>
              <ul className="text-xs text-slate-700 space-y-1.5 list-disc pl-4">
                <li>
                  Si ingresaste con Google, tocá <strong>Continuar con Google</strong> en «Ingresar» y revisá el selector de cuentas de tu dispositivo.
                </li>
                <li>
                  Buscá en tus casillas de correo mensajes previos con el asunto de verificación o bienvenida de <strong>El Negocio en el Bolsillo</strong>.
                </li>
                <li>
                  Si sos parte de un equipo (cajero o encargado), pedile al <strong>Dueño o Administrador</strong> que revise tu correo registrado en <em>Configuración y equipo</em>.
                </li>
              </ul>
            </div>
          )}

          <p className="mt-5 text-xs text-slate-500 leading-relaxed">
            Nota técnica: Google Sign-In está listo para usar. Si usás correo y contraseña por primera
            vez, recordá habilitar el proveedor en Firebase Console (Authentication → Sign-in method).
          </p>
          </div>
        </div>
      </div>
    </div>
  );
};
