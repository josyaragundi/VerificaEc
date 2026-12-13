import { useEffect, useRef, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Account } from "@/lib/history";
import { exchangeFailure, readAuthReturn } from "@/lib/auth-return";
import { Icon, Mark } from "./Icons";
import { Modal } from "./Modal";

type AuthConfig = {
  client: SupabaseClient;
  google: boolean;
  signup: boolean;
  callbackMessage: string;
  recovery: boolean;
};
let init: Promise<AuthConfig> | undefined;
const adminReturnKey = "verificaec:return-to-admin";

async function configure(): Promise<AuthConfig> {
  const res = await fetch("/api/auth/config", { cache: "no-store" });
  if (!res.ok) throw new Error();
  const { url, key } = await res.json();
  const client = createClient(url, key, {
    auth: { flowType: "pkce", detectSessionInUrl: false },
    global: {
      fetch: (input, opts) => fetch(input, { ...opts, cache: "no-store" }),
    },
  });
  const callback = readAuthReturn(location.search, location.hash);
  let callbackMessage = callback?.message ?? "";
  let recovery = false;
  if (callback) {
    const returnToAdmin = sessionStorage.getItem(adminReturnKey) === "1";
    sessionStorage.removeItem(adminReturnKey);
    history.replaceState(null, "", location.pathname);
    if (callback.code) {
      const { error } = await client.auth.exchangeCodeForSession(callback.code);
      if (error)
        callbackMessage = exchangeFailure(error.code, callback.recovery);
      else {
        recovery = callback.recovery;
        if (returnToAdmin && !recovery) location.replace("/admin");
      }
    }
  }
  const settings = await fetch(url + "/auth/v1/settings", {
    headers: { apikey: key },
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return {
    client,
    google: settings?.external?.google === true,
    signup: !settings?.disable_signup,
    callbackMessage,
    recovery,
  };
}
export function useAccess(refreshRoleOnMount = false) {
  const [config, setConfig] = useState<AuthConfig>();
  const [account, setAccount] = useState<Account>();
  const [failed, setFailed] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [keepChat, setKeepChat] = useState(false);
  const [version, setVersion] = useState(0);
  const [attempt, retry] = useState(0);
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    (init ??= configure())
      .then(async (conf) => {
        if (disposed) return;
        if (refreshRoleOnMount) {
          const { data, error } = await conf.client.auth.getSession();
          if (error) throw error;
          if (disposed) return;
          if (data.session) {
            const { error: refreshError } =
              await conf.client.auth.refreshSession();
            if (refreshError) throw refreshError;
          }
        }
        if (disposed) return;
        setConfig(conf);
        if (conf.recovery || conf.callbackMessage) setOpen(true);
        const { data } = conf.client.auth.onAuthStateChange(
          (event, session) => {
            if (disposed) return;
            const id = session?.user.id;
            if (previous.current && previous.current !== id) {
              setVersion((n) => n + 1);
              setOpen(false);
            }
            previous.current = id;
            setAccount(
              session
                ? {
                    id: session.user.id,
                    email: session.user.email ?? "Mi cuenta",
                    name:
                      session.user.user_metadata?.full_name ??
                      session.user.user_metadata?.name ??
                      undefined,
                    isAdmin: session.user.app_metadata?.role === "admin",
                    client: conf.client,
                  }
                : undefined,
            );
            if (event === "SIGNED_IN" && !conf.recovery) setOpen(false);
            setAuthReady(true);
          },
        );
        stop = () => data.subscription.unsubscribe();
      })
      .catch(() => {
        if (!disposed) {
          setFailed(true);
          setAuthReady(true);
        }
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [attempt, refreshRoleOnMount]);
  return {
    config,
    account,
    open,
    version,
    failed,
    authReady,
    keepChat,
    show: (preserve = false) => {
      setKeepChat(preserve);
      setOpen(true);
    },
    close: () => {
      setOpen(false);
      if (config) {
        config.recovery = false;
        config.callbackMessage = "";
      }
    },
    retry: () => {
      init = undefined;
      setFailed(false);
      setAuthReady(false);
      retry((n) => n + 1);
    },
  };
}

const titles = {
  login: "Iniciar sesión",
  register: "Crear cuenta",
  recover: "Recuperar contraseña",
  password: "Cambiar contraseña",
  account: "Mi cuenta",
};

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M21.35 12.27c0-.72-.06-1.25-.2-1.8H12v3.4h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.9-1.75 2.74-4.33 2.74-7.12Z"
      />
      <path
        fill="#34A853"
        d="M12 21.6c2.7 0 4.96-.88 6.61-2.4l-3.23-2.5c-.9.6-2.04.97-3.38.97-2.6 0-4.8-1.75-5.59-4.1H3.07v2.58A9.98 9.98 0 0 0 12 21.6Z"
      />
      <path
        fill="#FBBC05"
        d="M6.41 13.57a5.97 5.97 0 0 1 0-3.14V7.85H3.07a10 10 0 0 0 0 8.3l3.34-2.58Z"
      />
      <path
        fill="#EA4335"
        d="M12 6.33c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.95 3.35 14.7 2.4 12 2.4a9.98 9.98 0 0 0-8.93 5.45l3.34 2.58c.8-2.35 3-4.1 5.59-4.1Z"
      />
    </svg>
  );
}
export function AccountDialog({
  access,
  administration = false,
}: {
  access: ReturnType<typeof useAccess>;
  administration?: boolean;
}) {
  const { account, config, close } = access;
  const [page, setPage] = useState<keyof typeof titles>(
    config?.recovery ? "password" : account ? "account" : "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(config?.callbackMessage ?? "");
  const change = (next: keyof typeof titles) => {
    setPage(next);
    setPassword("");
    setMessage("");
  };
  async function act(action: typeof page | "google" | "logout") {
    if (!config || busy) return;
    const auth = config.client.auth;
    const home = location.origin + "/";
    setBusy(true);
    setMessage("");
    try {
      if (action === "logout") {
        const { error } = await auth.signOut({ scope: "local" });
        if (error) throw error;
        close();
      } else if (action === "google") {
        // Una redirección en esta pestaña descartaría el chat temporal.
        // Supabase comparte la sesión entre pestañas del mismo origen.
        const separate = access.keepChat;
        const tab = separate ? window.open("about:blank", "_blank") : null;
        if (separate && !tab) {
          setMessage(
            "El navegador bloqueó la pestaña de Google. Tu conversación sigue aquí. Puedes usar el acceso por correo.",
          );
          return;
        }
        try {
          if (tab) tab.opener = null;
          // El callback de Google usa la URL raíz autorizada en Supabase.
          if (administration) sessionStorage.setItem(adminReturnKey, "1");
          else sessionStorage.removeItem(adminReturnKey);
          const { data, error } = await auth.signInWithOAuth({
            provider: "google",
            options: {
              redirectTo: home,
              scopes: "email profile",
              skipBrowserRedirect: separate,
            },
          });
          if (error || !data.url) throw error ?? new Error();
          if (tab) {
            tab.location.replace(data.url);
            close();
          }
        } catch {
          if (administration) sessionStorage.removeItem(adminReturnKey);
          tab?.close();
          setMessage(
            "No se pudo abrir el acceso con Google. Inténtalo de nuevo o usa tu correo.",
          );
        }
      } else if (action === "login") {
        const { error } = await auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        close();
      } else if (action === "register") {
        const { data, error } = await auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: home },
        });
        if (error) throw error;
        if (data.session) close();
        else {
          change("login");
          setMessage(
            "Si el registro está disponible, recibirás un enlace. Ábrelo en este navegador para confirmar tu correo.",
          );
        }
      } else if (action === "recover") {
        const { error } = await auth.resetPasswordForEmail(email.trim(), {
          redirectTo: home + "?recuperar=1",
        });
        if (error) throw error;
        change("login");
        setMessage(
          "Si tu correo está registrado, recibirás un enlace para cambiar la contraseña. Ábrelo en este navegador.",
        );
      } else if (action === "password") {
        const { error } = await auth.updateUser({ password });
        if (error) throw error;
        change("account");
        setMessage("Contraseña actualizada.");
      }
    } catch (err) {
      const code = (err as { code?: string }).code;
      setMessage(
        code === "invalid_credentials"
          ? "Comprueba tu correo y contraseña."
          : code === "email_not_confirmed"
            ? "Confirma tu correo antes de iniciar sesión."
            : code === "weak_password"
              ? "Elige una contraseña más segura."
              : code === "over_email_send_rate_limit" ||
                  code === "over_request_rate_limit"
                ? "Hay demasiados intentos. Espera unos minutos."
                : code === "email_address_not_authorized"
                  ? "El envío de correos no está disponible para esta dirección en la versión de revisión. Puedes seguir como invitado."
                  : "No se pudo completar la operación. Vuelve a intentarlo.",
      );
    } finally {
      setBusy(false);
    }
  }
  const signing = page === "login" || page === "register";
  return (
    <Modal title={titles[page]} close={close}>
      {message && (
        <p className="form-message" role="status">
          {message}
        </p>
      )}
      {!config ? (
        <>
          <p>
            {access.failed
              ? "El acceso a cuentas no está disponible. Puedes seguir consultando como invitado."
              : "Preparando el acceso…"}
          </p>
          {access.failed && (
            <button className="primary" onClick={access.retry}>
              Reintentar
            </button>
          )}
        </>
      ) : page === "account" ? (
        <>
          <div className="user-card">
            <Mark />
            <strong>{account?.name || "Mi cuenta"}</strong>
            <span>{account?.email}</span>
          </div>
          <p>
            {administration
              ? "Puedes cerrar sesión para entrar con otra cuenta."
              : "Solo tú puedes abrir tus chats guardados. En el menú de cada conversación puedes cambiar su nombre o eliminarla."}
          </p>
          <button className="secondary" onClick={() => change("password")}>
            Cambiar contraseña
          </button>
          {!administration && account?.isAdmin && (
            <a className="secondary" href="/admin">
              Abrir panel de administración
            </a>
          )}
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void act("logout")}
          >
            <Icon name="exit" />
            Cerrar sesión
          </button>
        </>
      ) : (
        <>
          {signing && config.google && (
            <>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void act("google")}
              >
                <GoogleIcon />
                Continuar con Google
              </button>
              <div className="divider">o con tu correo</div>
            </>
          )}
          <form
            className="access-form"
            onSubmit={(e) => {
              e.preventDefault();
              void act(page);
            }}
          >
            {page !== "password" && (
              <label>
                Correo electrónico
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  placeholder="tu@correo.com"
                />
              </label>
            )}
            {page !== "recover" && (
              <label>
                {page === "password" ? "Nueva contraseña" : "Contraseña"}
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={page === "login" ? 1 : 8}
                  maxLength={128}
                  autoComplete={
                    page === "login" ? "current-password" : "new-password"
                  }
                  placeholder={
                    page === "login" ? "Tu contraseña" : "Al menos 8 caracteres"
                  }
                />
              </label>
            )}
            {page === "login" && (
              <button
                type="button"
                className="text-action"
                onClick={() => change("recover")}
              >
                Olvidé mi contraseña
              </button>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Un momento…"
                : page === "recover"
                  ? "Enviar enlace"
                  : page === "password"
                    ? "Guardar contraseña"
                    : titles[page]}
            </button>
          </form>
          {page === "login" ? (
            !administration &&
            config.signup && (
              <p className="access-switch">
                ¿Primera vez aquí?{" "}
                <button
                  className="text-action"
                  onClick={() => change("register")}
                >
                  Crear cuenta
                </button>
              </p>
            )
          ) : (
            <button
              className="text-action back-link"
              onClick={() => change(account ? "account" : "login")}
            >
              Volver {account ? "a mi cuenta" : "al inicio de sesión"}
            </button>
          )}
        </>
      )}
    </Modal>
  );
}
