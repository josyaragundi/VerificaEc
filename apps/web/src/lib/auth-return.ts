const googleUnavailable =
  "No se pudo completar el inicio de sesión con Google. Puedes entrar con tu correo y contraseña o seguir como invitado.";
const expiredLink =
  "El enlace ya no es válido. Solicita uno nuevo y ábrelo en el mismo navegador.";
const interrupted =
  "No se pudo completar el acceso. Vuelve a iniciarlo en este navegador.";

// Los errores llegan en la consulta o en el fragmento. Nunca mostrar texto
// externo, códigos de autorización ni detalles internos del proveedor.
export function readAuthReturn(search: string, hash: string) {
  const params = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  const values = [params, fragment].flatMap((part) =>
    ["error", "error_code", "error_description"].map((key) => part.get(key)),
  );
  const hasError = values.some((value) => value !== null);
  const code = params.get("code");
  const recovery = params.get("recuperar") === "1";
  if (!hasError && !code) return null;
  if (!hasError && code) return { code, recovery, message: "" };

  const reason = values.join(" ").toLowerCase();
  let message = interrupted;
  if (reason.includes("otp_expired")) {
    message = expiredLink;
  } else if (
    /invalid_client|external code|oauth_provider|bad_oauth|provider_disabled/.test(
      reason,
    )
  ) {
    message = googleUnavailable;
  } else if (reason.includes("access_denied") && !recovery) {
    message =
      "No se autorizó el acceso con Google. Puedes volver a intentarlo o seguir como invitado.";
  }
  return { code: null, recovery: false, message };
}

export function exchangeFailure(
  errorCode: string | undefined,
  recovery: boolean,
) {
  if (errorCode === "invalid_client") return googleUnavailable;
  if (errorCode === "otp_expired") return expiredLink;
  if (recovery)
    return "No pudimos validar la recuperación. Solicita un nuevo enlace en este navegador.";
  if (
    errorCode === "bad_code_verifier" ||
    errorCode === "pkce_verifier_not_found"
  )
    return "Vuelve a iniciar el acceso y complétalo en el mismo navegador.";
  return interrupted;
}
