import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { AccountDialog, useAccess } from "./components/Account";
import { AdminCatalog } from "./components/AdminCatalog";
import { AdminEvaluation } from "./components/AdminEvaluation";
import { AdminUpload } from "./components/AdminUpload";
import { Icon, Mark } from "./components/Icons";
import "./index.css";
import "./workspace.css";
import "./admin.css";

function Admin() {
  const access = useAccess(true);
  const { account, authReady, failed } = access;
  const [catalogRevision, setCatalogRevision] = useState(0);
  return (
    <div className="admin-shell">
      <header className="admin-bar">
        <div className="admin-brand">
          <Mark />
          <div>
            <strong>VerificaEC</strong>
            <small>Administración</small>
          </div>
        </div>
        <div className="admin-nav">
          <a href="/">
            Sitio público <Icon name="outward" size={15} />
          </a>
          {account?.isAdmin && (
            <button type="button" onClick={() => access.show()}>
              <Icon name="profile" /> {account.name || "Mi cuenta"}
            </button>
          )}
        </div>
      </header>
      <main className="admin-content">
        {authReady && !failed && account?.isAdmin ? (
          <>
            <header className="admin-heading">
              <h1>Documentos fuente</h1>
                <p>
                  Importa un plan oficial y el sistema analiza todo su contenido
                  para incorporarlo a la consulta en el chat.
                </p>
            </header>
            <div className="admin-grid">
              <div>
                <AdminUpload
                  key={account.id}
                  account={account}
                  onPublish={() =>
                    setCatalogRevision((revision) => revision + 1)
                  }
                />
              </div>
              <AdminCatalog account={account} revision={catalogRevision} />
            </div>
            <AdminEvaluation key={account.id} account={account} />
          </>
        ) : (
          <section className="admin-card admin-gate">
            <div className="admin-emblem">
              <Icon name="lock" size={23} />
            </div>
            <h1>Administración</h1>
            {!authReady ? (
              <p role="status">Verificando tu sesión…</p>
            ) : failed ? (
              <>
                <p role="status">
                  No pudimos comprobar la sesión. Vuelve a intentarlo.
                </p>
                <button className="primary" onClick={access.retry}>
                  Reintentar
                </button>
              </>
            ) : account ? (
              <>
                <p>Esta cuenta no tiene permisos para gestionar documentos.</p>
                <button className="primary" onClick={access.retry}>
                  Actualizar permisos
                </button>
                <button className="secondary" onClick={() => access.show()}>
                  Gestionar mi cuenta
                </button>
              </>
            ) : (
              <>
                <p>
                  Inicia sesión con tu cuenta administradora para gestionar
                  documentos.
                </p>
                <button className="primary" onClick={() => access.show()}>
                  Iniciar sesión
                </button>
              </>
            )}
          </section>
        )}
      </main>
      {access.open && <AccountDialog access={access} administration />}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Admin />
  </StrictMode>,
);
