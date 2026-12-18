import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || "Error inesperado al renderizar SubastaLatam.",
    };
  }

  componentDidCatch(error, info) {
    console.error("ErrorBoundary SubastaLatam:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ maxWidth: 640, margin: "48px auto", padding: 24 }}>
          <div className="sl-panel sl-stack" style={{ gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>
              No se pudo mostrar esta vista
            </h1>
            <p className="sl-card-desc" style={{ margin: 0 }}>
              {this.state.message}
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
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
                  localStorage.removeItem("subastalatam_sub_email");
                  window.history.replaceState({}, "", "/");
                  window.location.reload();
                }}
                className="sl-btn sl-btn-dark"
              >
                Limpiar sesión local
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
