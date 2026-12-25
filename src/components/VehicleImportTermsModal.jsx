import React, { useEffect, useState } from "react";
import { getAuthToken } from "../utils/authSession";

const COUNTRY_IMPORTER_RULES = {
  GT: {
    countryName: "Guatemala",
    taxLabel: "NIT / RTU activo en SAT",
    permitLabel: "Registro de importador / Agente aduanero autorizado (DUA-GT / DUCA)",
    notes:
      "Sujeto a IVA (12%), IPRIMA según tipo de vehículo y restricciones vigentes para eléctricos/salvamento.",
  },
  SV: {
    countryName: "El Salvador",
    taxLabel: "NIT / NRC activo (DGA)",
    permitLabel: "Registro de importador ante DGA y declaración DM",
    notes:
      "Cumplimiento de normativas de antigüedad, emisión y homologación vehicular.",
  },
  HN: {
    countryName: "Honduras",
    taxLabel: "RTN activo (SAR / Aduanas Honduras)",
    permitLabel: "Registro de importador y póliza/declaración SAR",
    notes:
      "Sujeto a aranceles, inspección física y requisitos de título/factura consularizados.",
  },
  MX: {
    countryName: "México",
    taxLabel: "RFC activo y Padrón de Importadores",
    permitLabel: "Encargo conferido / Agente aduanal (Pedimento)",
    notes:
      "Exige cumplimiento de NOM aplicables, NIV/VIN y restricciones por origen/año modelo.",
  },
  DEFAULT: {
    countryName: "País de destino",
    taxLabel: "Identificación fiscal / tributaria activa",
    permitLabel: "Habilitación de importador o agente aduanero autorizado",
    notes:
      "La empresa importadora asume los requisitos, aranceles y trámites de su país.",
  },
};

export function VehicleImportTermsModal({
  isOpen,
  onClose,
  apiUrl,
  listing,
  defaultCountry = "GT",
  onVerified,
}) {
  const [destinationCountry, setDestinationCountry] = useState(defaultCountry);
  const [importerEntityType, setImporterEntityType] = useState("COMPANY");
  const [companyName, setCompanyName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [importerLicense, setImporterLicense] = useState("");
  const [customsBrokerName, setCustomsBrokerName] = useState("");
  const [customsMode, setCustomsMode] = useState("REGISTERED_COMPANY");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedResponsibility, setAcceptedResponsibility] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    const c = String(
      listing?.destination_country || listing?.country_code || defaultCountry || "GT"
    ).toUpperCase();
    setDestinationCountry(c);
    setError("");
    setSuccessMsg("");
  }, [isOpen, listing, defaultCountry]);

  if (!isOpen) return null;

  const rule = COUNTRY_IMPORTER_RULES[destinationCountry] || COUNTRY_IMPORTER_RULES.DEFAULT;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (importerEntityType !== "COMPANY") {
      setError(
        "Para importar vehículos en subastas internacionales debes registrarte como empresa importadora (no persona individual sin habilitación)."
      );
      return;
    }
    if (!companyName.trim() || !taxId.trim() || !importerLicense.trim()) {
      setError(
        "Completa razón social, identificación fiscal y registro de importador/agente aduanero."
      );
      return;
    }
    if (!acceptedTerms || !acceptedResponsibility) {
      setError(
        "Debes aceptar los Términos de Importación y la responsabilidad legal de la empresa importadora."
      );
      return;
    }

    setSubmitting(true);
    try {
      const token = getAuthToken() || "";
      const payload = {
        clauseVersion: "VEHICLE_IMPORT_TERMS_V1_2026",
        countryCode: destinationCountry,
        role: "BUYER_IMPORTER_COMPANY",
        operationType: "VEHICLE_IMPORT_AUCTION",
        planId: "IMPORTER_VERIFIED",
        categoryId: "VEHICLES",
        snapshot: {
          listingId: listing?.id || null,
          vehicleVin: listing?.vehicle_vin || null,
          importerEntityType,
          companyName: companyName.trim(),
          taxId: taxId.trim(),
          importerLicense: importerLicense.trim(),
          customsMode,
          customsBrokerName: customsBrokerName.trim(),
          acceptedResponsibility: true,
        },
      };

      const res = await fetch(`${apiUrl}/api/legal/consents`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "No se pudo registrar la habilitación de importador.");
        return;
      }

      setSuccessMsg(
        `Empresa importadora habilitada para ${rule.countryName} (Hash: ${String(data.consentHash || "").slice(0, 12)}...).`
      );
      onVerified?.({
        countryCode: destinationCountry,
        companyName: companyName.trim(),
        taxId: taxId.trim(),
        importerLicense: importerLicense.trim(),
        customsMode,
        customsBrokerName: customsBrokerName.trim(),
        consentHash: data.consentHash,
      });
    } catch (err) {
      setError(err.message || "Error de red al validar habilitación.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.75)",
        display: "grid",
        placeItems: "center",
        zIndex: 70,
        padding: 16,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 540,
          maxHeight: "90vh",
          overflowY: "auto",
          background: "#0f172a",
          color: "#f8fafc",
          border: "1px solid rgba(255,255,255,0.16)",
          borderRadius: 16,
          padding: 20,
          display: "grid",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
            Habilitación de Empresa Importadora — Subasta de Vehículos
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "transparent", color: "#94a3b8", border: "none", fontSize: 20, cursor: "pointer" }}
          >
            ×
          </button>
        </div>

        <div
          style={{
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 12,
            padding: 12,
            fontSize: 12.5,
            lineHeight: 1.5,
            color: "#cbd5e1",
          }}
        >
          <strong>Términos y Condiciones (EE. UU. → {rule.countryName}):</strong>{" "}
          SubastaLatam es una plataforma de intermediación. Las empresas en EE. UU. pueden publicar
          la subasta, pero los requisitos, permisos, aranceles y trámites aduanales de cada país
          son responsabilidad exclusiva de la <strong>empresa importadora</strong>. Solo empresas
          verificadas pueden conectarse por API a la logística/aduanas (no personas individuales).
          <div style={{ marginTop: 6, color: "#fde047" }}>
            Requisitos {rule.countryName}: {rule.taxLabel} · {rule.permitLabel}.
          </div>
          <div style={{ marginTop: 4, color: "#94a3b8" }}>{rule.notes}</div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              País de importación
              <select
                value={destinationCountry}
                onChange={(e) => setDestinationCountry(e.target.value)}
                style={{ background: "#020617", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 10px" }}
              >
                <option value="GT">Guatemala (GT)</option>
                <option value="SV">El Salvador (SV)</option>
                <option value="HN">Honduras (HN)</option>
                <option value="MX">México (MX)</option>
                <option value="DEFAULT">Otro país LATAM</option>
              </select>
            </label>

            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              Tipo de comprador
              <select
                value={importerEntityType}
                onChange={(e) => setImporterEntityType(e.target.value)}
                style={{ background: "#020617", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 10px" }}
              >
                <option value="COMPANY">Empresa Importadora (Requerido)</option>
                <option value="INDIVIDUAL">Persona Individual (No habilitada)</option>
              </select>
            </label>
          </div>

          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            Razón social de la empresa importadora
            <input
              type="text"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Ej. Importadora del Istmo, S.A."
              style={{ background: "#020617", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 10px" }}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              {rule.taxLabel}
              <input
                type="text"
                required
                value={taxId}
                onChange={(e) => setTaxId(e.target.value)}
                placeholder="NIT / RTN / RFC"
                style={{ background: "#020617", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 10px" }}
              />
            </label>

            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              Registro / Patente / Habilitación
              <input
                type="text"
                required
                value={importerLicense}
                onChange={(e) => setImporterLicense(e.target.value)}
                placeholder="Número de registro o agente"
                style={{ background: "#020617", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 10px" }}
              />
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              Modalidad aduanal
              <select
                value={customsMode}
                onChange={(e) => setCustomsMode(e.target.value)}
                style={{ background: "#020617", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 10px" }}
              >
                <option value="REGISTERED_COMPANY">Empresa registrada en SubastaLatam</option>
                <option value="OWN_CUSTOMS_BROKER">Agente aduanero propio de la empresa</option>
              </select>
            </label>

            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              Agente aduanero / Empresa asignada
              <input
                type="text"
                value={customsBrokerName}
                onChange={(e) => setCustomsBrokerName(e.target.value)}
                placeholder="Opcional si eliges empresa en plataforma"
                style={{ background: "#020617", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 10px" }}
              />
            </label>
          </div>

          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12 }}>
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
            />
            <span>
              Acepto los Términos y Condiciones de importación vehicular y el acceso API exclusivo
              para empresas verificadas.
            </span>
          </label>

          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12 }}>
            <input
              type="checkbox"
              checked={acceptedResponsibility}
              onChange={(e) => setAcceptedResponsibility(e.target.checked)}
            />
            <span>
              Declaro que mi empresa cumple los requisitos legales, fiscales y aduaneros de{" "}
              {rule.countryName} y asume la responsabilidad de la importación.
            </span>
          </label>

          {error && <div style={{ color: "#fca5a5", fontSize: 12 }}>{error}</div>}
          {successMsg && <div style={{ color: "#86efac", fontSize: 12 }}>{successMsg}</div>}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
            <button
              type="button"
              onClick={onClose}
              style={{ padding: "9px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "transparent", color: "#e2e8f0", cursor: "pointer" }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              style={{ padding: "9px 16px", borderRadius: 10, border: "none", background: "#22c55e", color: "#052e16", fontWeight: 900, cursor: "pointer" }}
            >
              {submitting ? "Registrando..." : "Registrar y habilitar puja"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
