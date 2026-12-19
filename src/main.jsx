### Mejoras aplicadas a `src/main.jsx`

1. **Recuperación automática tras nuevos despliegues en Render (`vite:preloadError`):** cuando se publica una nueva versión en Vite/Render y el usuario tiene una pestaña abierta con chunks viejos, recarga automáticamente una sola vez (protegido contra bucles con `sessionStorage`) en lugar de quedar en pantalla de error.
2. **Reintento suave sin recargar toda la app:** agrega el botón **Reintentar vista** para recuperarse de fallos puntuales sin perder el estado en memoria.
3. **Diagnóstico listo para soporte:** genera un código de incidente (`ERR-...`), captura el `componentStack` en un bloque desplegable y agrega un botón **Copiar diagnóstico** para enviar a `soporte@subastalatam.com` o `haroldocana@comptech.lat`.
4. **Limpieza segura de sesión local:** envuelve `localStorage` en `try/catch` (evita fallos en navegación privada/WebViews restringidos) y limpia solo las claves de sesión sin borrar la cola offline de pruebas `SHA-256` en IndexedDB.
5. **Validación segura del contenedor `#root`:** evita fallos silenciosos si el nodo raíz no existe en el DOM.

---

### `src/main.jsx` actualizado

```jsx
import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

const SUPPORT_EMAIL = "soporte@subastalatam.com";
const PRELOAD_RELOAD_KEY = "subastalatam_vite_preload_reloaded";

// Recuperación controlada si un nuevo deploy invalida chunks previos de Vite
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    try {
      const alreadyReloaded = sessionStorage.getItem(PRELOAD_RELOAD_KEY);
      if (!alreadyReloaded) {
        event.preventDefault();
        sessionStorage.setItem(PRELOAD_RELOAD_KEY, "1");
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  });
}

function createErrorId() {
  return `ERR-${Math.floor(100000 + Math.random() * 900000)}`;
}

function clearLocalSessionSafely() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith("subastalatam_")) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem(PRELOAD_RELOAD_KEY);
  } catch {
    // Ignorar en modos privados o WebViews sin acceso a Storage
  }
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      errorId: "",
      message: "",
      componentStack: "",
      occurredAt: "",
      copied: false,
    };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorId: createErrorId(),
      message: error?.message || "Error inesperado al renderizar SubastaLatam.",
      occurredAt: new Date().toISOString(),
      copied: false,
    };
  }

  componentDidCatch(error, info) {
    const componentStack = info?.componentStack || "";
    this.setState({ componentStack });
    console.error("ErrorBoundary SubastaLatam:", {
      errorId: this.state.errorId,
      error,
      componentStack,
    });
  }

  handleSoftReset = () => {
    this.setState({
      hasError: false,
      errorId: "",
      message: "",
      componentStack: "",
      occurredAt: "",
      copied: false,
    });
  };

  handleCopyDiagnostic = async () => {
    const diagnostic = [
      `SubastaLatam Diagnostic Report`,
      `ID: ${this.state.errorId}`,
      `Fecha UTC: ${this.state.occurredAt}`,
      `URL: ${window.location.href}`,
      `Mensaje: ${this.state.message}`,
      this.state.componentStack
        ? `Component Stack:\n${this.state.componentStack.trim()}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard?.writeText(diagnostic);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      this.setState({ copied: false });
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ maxWidth: 660, margin: "48px auto", padding: 20 }}>
          <div className="sl-panel sl-stack" style={{ gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <span className="sl-currency-pill">SubastaLatam · Recuperación</span>
              <span className="sl-card-meta">
                Ref: <code>{this.state.errorId}</code>
              </span>
            </div>

            <h1 style={{ margin: 0, fontSize: 21, fontWeight: 900 }}>
              No se pudo mostrar esta vista
            </h1>

            <div className="sl-alert sl-alert-danger">
              <span>{this.state.message}</span>
            </div>

            <p className="sl-card-desc" style={{ margin: 0 }}>
              Tus pruebas de video offline en cola (IndexedDB) permanecen seguras. Si el
              problema persiste, copia el diagnóstico y envíalo a{" "}
              <strong>{SUPPORT_EMAIL}</strong>.
            </p>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={this.handleSoftReset}
                className="sl-btn sl-btn-accent"
              >
                Reintentar vista
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="sl-btn sl-btn-primary"
              >
                Recargar SubastaLatam
              </button>
              <button
                type="button"
                onClick={() => {
                  window.history.replaceState({}, "", "/");
                  window.location.reload();
                }}
                className="sl-btn sl-btn-light"
              >
                Volver al inicio
              </button>
              <button
                type="button"
                onClick={() => {
                  clearLocalSessionSafely();
                  window.history.replaceState({}, "", "/");
                  window.location.reload();
                }}
                className="sl-btn sl-btn-dark"
              >
                Limpiar sesión local
              </button>
              <button
                type="button"
                onClick={this.handleCopyDiagnostic}
                className="sl-btn sl-btn-light"
              >
                {this.state.copied ? "Diagnóstico copiado" : "Copiar diagnóstico"}
              </button>
            </div>

            {this.state.componentStack && (
              <details style={{ fontSize: 11.5, color: "var(--muted)" }}>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                  Ver detalle técnico
                </summary>
                <pre
                  style={{
                    marginTop: 8,
                    padding: 10,
                    borderRadius: 10,
                    background: "var(--surface-soft)",
                    border: "1px solid var(--line)",
                    overflowX: "auto",
                    fontSize: 11,
                    lineHeight: 1.45,
                  }}
                >
                  {this.state.componentStack.trim()}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("No se encontró el contenedor #root para montar SubastaLatam.");
}

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
```
