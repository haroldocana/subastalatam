```jsx
import React, { useEffect, useMemo, useState } from "react";
import {
  Truck,
  ShieldCheck,
  CheckCircle2,
  FileCheck2,
  MapPin,
  Clock,
  Lock,
  AlertCircle,
  Search,
  Phone,
} from "lucide-react";
import { formatCountryMoney, localToUsd } from "../data/catalogData";
import LegalTermsGate from "./LegalTermsGate";

const DEFAULT_ADMIN_EMAIL = "haroldocana@comptech.lat";

async function parseSafeJson(res) {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
  }
}

function getCarrierBadgeStyle(status = "") {
  if (status === "Aprobado") {
    return { background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0" };
  }
  if (status === "Observado") {
    return { background: "#fff1f2", color: "#9f1239", border: "1px solid #fecdd3" };
  }
  return { background: "#fffbeb", color: "#92400e", border: "1px solid #fcd34d" };
}

export default function CarrierRegistration({
  country = {
    code: "GT",
    name: "Guatemala",
    currency: "GTQ",
    symbol: "Q",
    rate: 7.8,
    flag: "🇬🇹",
    taxIdLabel: "NIT / DPI",
    phonePrefix: "+502",
    carrierRequirements: [],
  },
  carriers = [],
  selectedCarrierId,
  onSelectCarrier,
  onRegisterCarrier,
  onLogEvent,
  apiUrl = "",
  currentUser = null,
  accessState = null,
}) {
  const [companyName, setCompanyName] = useState("");
  const [contactEmail, setContactEmail] = useState(currentUser?.email || "");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [serviceType, setServiceType] = useState(
    "Courier nacional y entrega puerta a puerta"
  );
  const [docNumber, setDocNumber] = useState("");
  const [coverage, setCoverage] = useState("");
  const [eta, setEta] = useState("24 a 48 horas");
  const [baseRateLocal, setBaseRateLocal] = useState("");
  const [acceptedReqs, setAcceptedReqs] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [lastConsent, setLastConsent] = useState(null);
  const [carrierSearch, setCarrierSearch] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (currentUser?.email && !contactEmail) {
      setContactEmail(currentUser.email);
    }
  }, [currentUser?.email, contactEmail]);

  useEffect(() => {
    setAcceptedReqs(false);
    setAcceptedLegal(false);
    setErrorMsg("");
    setSuccessMsg("");
  }, [country.code]);

  const safeCarriers = Array.isArray(carriers) ? carriers : [];

  const countryCarriers = useMemo(
    () => safeCarriers.filter((c) => c.countryCode === country.code),
    [safeCarriers, country.code]
  );

  const visibleCarriers = useMemo(() => {
    const q = carrierSearch.trim().toLowerCase();
    if (!q) return countryCarriers;
    return countryCarriers.filter(
      (c) =>
        String(c.companyName || "").toLowerCase().includes(q) ||
        String(c.coverage || "").toLowerCase().includes(q) ||
        String(c.docNumber || "").toLowerCase().includes(q) ||
        String(c.serviceType || "").toLowerCase().includes(q)
    );
  }, [countryCarriers, carrierSearch]);

  const canTransport = Boolean(accessState?.can_transport);

  const previewRateUsd = useMemo(() => {
    const parsed = parseFloat(baseRateLocal);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return localToUsd(parsed, country);
  }, [baseRateLocal, country]);

  async function handleConsentRecorded(consentPayload) {
    const emailToUse = (contactEmail || currentUser?.email || "").trim().toLowerCase();
    const enriched = {
      ...consentPayload,
      email: emailToUse || companyName.trim() || "courier@subastalatam",
    };
    setLastConsent(enriched);

    onLogEvent?.({
      type: "CONSENTIMIENTO_LEGAL",
      countryCode: country.code,
      actor: enriched.email,
      detail: `Cláusulas ${enriched.clauseVersion} aceptadas para logística (${country.name}).`,
    });

    if (!apiUrl) return enriched;

    try {
      const headers = { "Content-Type": "application/json" };
      if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
      if (currentUser?.email) headers["x-user-email"] = currentUser.email;

      const res = await fetch(`${apiUrl}/api/legal/consents`, {
        method: "POST",
        headers,
        body: JSON.stringify(enriched),
      });
      if (res.ok) {
        const data = await parseSafeJson(res);
        const withHash = {
          ...enriched,
          consentHash: data.consentHash || null,
        };
        setLastConsent(withHash);
        return withHash;
      }
    } catch {
      // Mantiene registro local en bitácora si falla la red
    }
    return enriched;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    const parsedRate = parseFloat(baseRateLocal);
    const emailToUse = (contactEmail || currentUser?.email || "").trim().toLowerCase();

    if (!companyName.trim() || !docNumber.trim() || !coverage.trim()) {
      setErrorMsg(
        "Completa el nombre del transportista, el documento fiscal/identificación y la cobertura."
      );
      return;
    }
    if (apiUrl && (!emailToUse || !emailToUse.includes("@"))) {
      setErrorMsg(
        "Ingresa un correo de contacto válido para registrar el expediente de logística."
      );
      return;
    }
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setErrorMsg(
        `Ingresa una tarifa base válida mayor a 0 en ${country.currency}.`
      );
      return;
    }
    if (!acceptedReqs) {
      setErrorMsg(
        `Debes confirmar que cumples con los requisitos de courier para ${country.name}.`
      );
      return;
    }
    if (!acceptedLegal) {
      setErrorMsg(
        `Debes aceptar las cláusulas legales de logística, retención hasta entrega y webhooks HMAC para ${country.name}.`
      );
      return;
    }

    const rateUsd = localToUsd(parsedRate, country);

    const newCarrier = {
      id: `car-${Date.now()}`,
      companyName: companyName.trim(),
      countryCode: country.code,
      serviceType: serviceType.trim(),
      coverage: coverage.trim(),
      eta: eta.trim() || "24 a 72 horas",
      baseRateUsd: rateUsd,
      docNumber: docNumber.trim(),
      phoneNumber: phoneNumber.trim() || null,
      contactEmail: emailToUse || null,
      status: "Pendiente de revisión",
    };

    setIsSubmitting(true);
    try {
      let riskNotice = "";
      if (apiUrl && emailToUse) {
        const res = await fetch(`${apiUrl}/api/onboarding/apply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: emailToUse,
            fullNameOrBusiness: companyName.trim(),
            roleType: "LOGISTICS_PROVIDER",
            countryCode: country.code,
            taxOrNationalId: docNumber.trim(),
            phoneNumber: phoneNumber.trim(),
            addressLine: coverage.trim(),
            legalConsent: lastConsent,
          }),
        });
        const data = await parseSafeJson(res);
        if (!res.ok) {
          setErrorMsg(
            data.error || "No se pudo registrar el expediente de logística en el servidor."
          );
          return;
        }
        if (data.application?.fraud_risk_score !== undefined) {
          riskNotice = ` Riesgo antifraude inicial: ${data.application.fraud_risk_score}.`;
        }
      }

      onRegisterCarrier?.(newCarrier);
      onSelectCarrier?.(newCarrier.id);

      onLogEvent?.({
        type: "REGISTRO_COURIER",
        countryCode: country.code,
        actor: emailToUse || companyName.trim(),
        detail: `Registro de transportista "${newCarrier.companyName}" (${newCarrier.docNumber}) en ${country.name} con tarifa base ${formatCountryMoney(
          rateUsd,
          country
        )}.`,
      });

      setCompanyName("");
      setDocNumber("");
      setPhoneNumber("");
      setCoverage("");
      setBaseRateLocal("");
      setAcceptedReqs(false);
      setAcceptedLegal(false);
      setSuccessMsg(
        `Transportista registrado para ${country.name}. Quedó bloqueado para operar hasta suscripción activa y aprobación de ${DEFAULT_ADMIN_EMAIL}.${riskNotice}`
      );
    } catch (err) {
      setErrorMsg(`Error al enviar el registro: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="sl-stack">
      <div
        className="sl-panel"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div>
          <p className="sl-card-cat">
            Transporte y Couriers · {country.flag} {country.name} ({country.currency})
          </p>
          <h1 className="sl-section-title" style={{ fontSize: 20 }}>
            Registro de Transportistas y Entrega de Paquetes por País
          </h1>
          <p className="sl-section-sub">
            Inscribe couriers o repartidores locales con los requisitos oficiales de{" "}
            {country.name}. Ninguna empresa puede transportar sin validación y aprobación
            de <strong>{DEFAULT_ADMIN_EMAIL}</strong>.
          </p>
        </div>

        <span className="sl-currency-pill" style={{ padding: "7px 13px", fontSize: 12.5 }}>
          <Truck size={15} />
          {countryCarriers.length} transportista(s) en {country.name}
        </span>
      </div>

      {accessState && !canTransport && (
        <div className="sl-alert sl-alert-warn">
          <Lock size={16} />
          <div>
            <strong>Transporte bloqueado:</strong> tu cuenta aún no tiene permiso activo
            de logística (<code>can_transport</code>). Completa tu registro por país,
            suscripción de logística y espera la aprobación del administrador.
          </div>
        </div>
      )}

      <div className="sl-grid-2" style={{ gap: 20, alignItems: "start" }}>
        {/* COLUMNA IZQUIERDA: REQUISITOS + FORMULARIO */}
        <div className="sl-stack" style={{ gap: 18 }}>
          <div
            className="sl-panel sl-stack"
            style={{
              gap: 10,
              background: "#fffbeb",
              borderColor: "#fcd34d",
              color: "#78350f",
            }}
          >
            <strong
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                fontSize: 13.5,
              }}
            >
              <FileCheck2 size={16} color="#b45309" />
              Requisitos obligatorios para courier en {country.name} ({country.taxIdLabel})
            </strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.55 }}>
              {(country.carrierRequirements || []).map((req, idx) => (
                <li key={idx}>{req}</li>
              ))}
            </ul>
          </div>

          <form onSubmit={handleSubmit} className="sl-panel sl-stack" style={{ gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
              Registrar nuevo transportista / courier ({country.name})
            </h2>

            {errorMsg && (
              <div className="sl-alert sl-alert-danger">
                <AlertCircle size={16} />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="sl-alert sl-alert-ok">
                <CheckCircle2 size={16} />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="sl-grid-2" style={{ gap: 12 }}>
              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Nombre de empresa o transportista *
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ej. Envíos Rápidos del Sur"
                  className="sl-input"
                />
              </div>

              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Correo de contacto / operación *
                </label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="logistica@empresa.com"
                  className="sl-input"
                />
              </div>
            </div>

            <div className="sl-grid-3" style={{ gap: 12 }}>
              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  {country.taxIdLabel} / Registro *
                </label>
                <input
                  type="text"
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  placeholder={`Ej. ${country.taxIdLabel}-123456`}
                  className="sl-input"
                />
              </div>

              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Teléfono operativo
                </label>
                <input
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder={`${country.phonePrefix || "+502"} 5555-0000`}
                  className="sl-input"
                />
              </div>

              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Tipo de servicio
                </label>
                <select
                  value={serviceType}
                  onChange={(e) => setServiceType(e.target.value)}
                  className="sl-select"
                >
                  <option value="Courier nacional y entrega puerta a puerta">
                    Courier nacional y puerta a puerta
                  </option>
                  <option value="Mensajería urbana exprés">
                    Mensajería urbana exprés
                  </option>
                  <option value="Carga pesada y vehículos">
                    Carga pesada y vehículos
                  </option>
                </select>
              </div>
            </div>

            <div className="sl-grid-3" style={{ gap: 12 }}>
              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Tiempo estimado (ETA)
                </label>
                <input
                  type="text"
                  value={eta}
                  onChange={(e) => setEta(e.target.value)}
                  placeholder="Ej. 24 a 48 horas"
                  className="sl-input"
                />
              </div>

              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Cobertura en {country.name} *
                </label>
                <input
                  type="text"
                  value={coverage}
                  onChange={(e) => setCoverage(e.target.value)}
                  placeholder="Capital, zonas costeras y ciudades"
                  className="sl-input"
                />
              </div>

              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Tarifa base ({country.currency}) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={baseRateLocal}
                  onChange={(e) => setBaseRateLocal(e.target.value)}
                  placeholder={`Monto en ${country.symbol}`}
                  className="sl-input"
                />
              </div>
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                fontSize: 12,
                color: "#334155",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={acceptedReqs}
                onChange={(e) => setAcceptedReqs(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                Declaro que la información y documentación cumplen con las normativas y
                requisitos de transporte vigentes en <strong>{country.name}</strong>.
              </span>
            </label>

            <LegalTermsGate
              countryCode={country.code}
              role="LOGISTICS_PROVIDER"
              operationType="ACCOUNT_ONBOARDING"
              planId="CATALOG_FREE"
              categoryId="CATALOG_ITEM"
              grossAmountUsd={0}
              shippingUsd={previewRateUsd}
              accessState={currentUser ? accessState : null}
              accepted={acceptedLegal}
              onAcceptedChange={setAcceptedLegal}
              onConsentRecorded={handleConsentRecorded}
            />

            <button
              type="submit"
              disabled={isSubmitting}
              className="sl-btn sl-btn-primary"
              style={{ width: "100%", padding: "11px 16px" }}
            >
              <Truck size={15} />
              {isSubmitting ? "Enviando expediente..." : "Enviar registro de transportista"}
            </button>
          </form>
        </div>

        {/* COLUMNA DERECHA: COURIERS REGISTRADOS */}
        <div className="sl-panel sl-stack" style={{ gap: 14 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
              Transportistas en {country.flag} {country.name}
            </h2>
            <span className="sl-card-meta">{visibleCarriers.length} visible(s)</span>
          </div>

          {countryCarriers.length > 2 && (
            <div className="sl-search-wrap">
              <Search size={15} className="sl-search-icon" />
              <input
                type="text"
                value={carrierSearch}
                onChange={(e) => setCarrierSearch(e.target.value)}
                placeholder="Buscar courier por nombre, zona o documento..."
                className="sl-input"
                style={{ paddingLeft: 36 }}
              />
            </div>
          )}

          {visibleCarriers.length === 0 ? (
            <p
              className="sl-card-desc"
              style={{ textAlign: "center", padding: "24px 8px", margin: 0 }}
            >
              {countryCarriers.length === 0
                ? `Aún no hay couriers registrados para ${country.name}. Puedes registrar el primero en el formulario.`
                : "No hay transportistas que coincidan con tu búsqueda."}
            </p>
          ) : (
            <div className="sl-stack" style={{ gap: 12 }}>
              {visibleCarriers.map((car) => {
                const isSelected = selectedCarrierId === car.id;
                return (
                  <div
                    key={car.id}
                    style={{
                      padding: 14,
                      borderRadius: 14,
                      border: isSelected
                        ? "1.5px solid var(--brand)"
                        : "1px solid var(--line)",
                      background: isSelected ? "#eff6ff" : "var(--surface-soft)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 8,
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>
                          {car.companyName}
                        </strong>
                        <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                          {car.serviceType} · <code>{car.docNumber}</code>
                        </div>
                      </div>
                      <span
                        style={{
                          ...getCarrierBadgeStyle(car.status),
                          padding: "3px 9px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {car.status}
                      </span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 12,
                        fontSize: 11.5,
                        color: "#475569",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <MapPin size={13} color="var(--muted)" />
                        {car.coverage}
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <Clock size={13} color="var(--muted)" />
                        {car.eta}
                      </span>
                      {car.phoneNumber && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Phone size={13} color="var(--muted)" />
                          {car.phoneNumber}
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        paddingTop: 8,
                        borderTop: "1px solid var(--line)",
                      }}
                    >
                      <strong style={{ fontSize: 12.5 }}>
                        Tarifa: {formatCountryMoney(car.baseRateUsd, country)}
                      </strong>
                      <button
                        type="button"
                        onClick={() => onSelectCarrier?.(car.id)}
                        className={`sl-btn ${isSelected ? "sl-btn-primary" : "sl-btn-dark"}`}
                        style={{ minHeight: 32, padding: "6px 12px", fontSize: 12 }}
                      >
                        {isSelected ? "Seleccionado" : "Usar courier"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="sl-alert sl-alert-ok" style={{ fontSize: 11.5 }}>
            <ShieldCheck size={15} />
            <span>
              Los transportistas en estado <strong>Pendiente de revisión</strong> pueden
              ser aprobados, recibir API Key + secreto HMAC o ser observados desde el
              módulo de Administración.
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
```
