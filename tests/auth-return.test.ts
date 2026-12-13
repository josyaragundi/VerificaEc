import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exchangeFailure,
  readAuthReturn,
} from "../apps/web/src/lib/auth-return.ts";

test("los fallos del proveedor no se muestran como enlaces de correo caducados", () => {
  for (const detail of [
    "Unable+to+exchange+external+code",
    "invalid_client",
    "bad_oauth_callback",
  ]) {
    for (const [query, hash] of [
      ["?error=server_error&error_description=" + detail, ""],
      [
        "",
        "#error=server_error&error_code=unexpected_failure&error_description=" +
          detail,
      ],
    ]) {
      const result = readAuthReturn(query, hash);
      assert.equal(result?.code, null);
      assert.match(result!.message, /Google/);
      assert.doesNotMatch(
        result!.message,
        /caduc|enlace|invalid_client|external code/,
      );
    }
  }
});
test("no muestra detalles externos ni acepta códigos si el retorno incluye un error", () => {
  const response = readAuthReturn(
    "?code=ejemplo&recuperar=1",
    "#error_code=unexpected_failure&error_description=texto+externo",
  );
  assert.equal(response?.code, null);
  assert.equal(response?.recovery, false);
  assert.doesNotMatch(
    response!.message,
    /ejemplo|texto externo|unexpected_failure/,
  );
  assert.equal(readAuthReturn("?tema=agua", "#fuentes"), null);
});
test("separa una cancelación de Google de un enlace de correo vencido", () => {
  assert.match(
    readAuthReturn("", "#error=access_denied")!.message,
    /No se autorizó/,
  );
  assert.match(
    readAuthReturn("?error=access_denied&error_code=otp_expired", "")!.message,
    /enlace/,
  );
  assert.match(exchangeFailure("bad_code_verifier", false), /mismo navegador/);
  assert.match(exchangeFailure("invalid_client", false), /Google/);
  assert.doesNotMatch(exchangeFailure(undefined, false), /caduc|enlace/);
});
test("el código de acceso y el de recuperación conservan sus destinos", () => {
  assert.deepEqual(readAuthReturn("?code=ejemplo", ""), {
    code: "ejemplo",
    recovery: false,
    message: "",
  });
  assert.deepEqual(readAuthReturn("?recuperar=1&code=ejemplo", ""), {
    code: "ejemplo",
    recovery: true,
    message: "",
  });
  assert.equal(
    readAuthReturn("?code=ejemplo&recuperar=0", "")?.recovery,
    false,
  );
});
