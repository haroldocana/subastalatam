import React, { useEffect, useState } from "react";
import { Truck, Plane, ShieldCheck, KeyRound } from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL || "";

export default function UsToMiamiShippingSelector({
  originZip = "10001",
  destinationCountry = "GT",
  weightLb = 2,
  onSelectShipping,
}) {
  const [data, setData] = useState(null);
  const [selectedDomestic, setSelectedDomestic] = useState(null);
  const [selectedForwarder, setSelectedForwarder] = useState(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);

  const [regName, setRegName] = useState("");
  const [regMiamiAddr, setRegMiamiAddr] = useState("");
  const [regRate, setRegRate] = useState("3.50");
  const [regResult, setRegResult] = useState(null);

  useEffect(() => {
    fetch(`${API_BASE}/api/shipping/us-to-miami/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ originZip, destinationCountry, weightLb }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!json) return;
        setData(json);
        if (json.domesticQuotes?.[0]) setSelectedDomestic(json.domesticQuotes[0]);
        if (json.forwarders?.[0]) setSelectedForwarder(json.forwarders[0]);
      })
      .catch(() => {});
  }, [originZip, destinationCountry, weightLb]);

  useEffect(() => {
    if (!selectedDomestic || !selectedForwarder) return;
    const forwarderEst = Number(
      (Number(selectedForwarder.rate_per_lb_usd || 3.5) * Math.max(1, Number(weightLb) || 1)).toFixed(2)
    );
    onSelectShipping?.({
      domesticCarrier: selectedDomestic.carrier,
      domesticService: selectedDomestic.service,
      domesticUsd: selectedDomestic.priceUsd,
      forwarderName: selectedForwarder.carrier_name,
      forwarderEstUsd: forwarderEst,
      totalEstUsd: Number((selectedDomestic.priceUsd + forwarderEst).toFixed(2)),
    });
  }, [selectedDomestic, selectedForwarder, weightLb]);

  async function handleRegisterCarrier(e) {
    e.preventDefault();
    setRegResult(null);
    const res = await fetch(`${API_BASE}/api/carriers/register-us`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        carrierName: regName.trim(),
        countryCode: destinationCountry,
        serviceLeg: "MIAMI_HUB_FORWARDER",
        miamiHubAddress: regMiamiAddr.trim(),
        supportedDestinations: [destinationCountry],
        ratePerLbUsd: Number(regRate) || 3.5,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setRegResult(json);
  }

  return (
    <div className="sl-panel sl-stack" style={{ gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <strong style={{ fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Plane size={15} color="var(--brand)" /> Envío US → Miami Hub (33166) → {destinationCountry}
        </strong>
        <button
          type="button"
          className="sl-btn sl-btn-light"
          style={{ fontSize: 11.5, minHeight: 28 }}
          onClick={() => setShowRegisterModal((v) => !v)}
        >
          <KeyRound size={13} /> ¿Eres courier (CPX/QuickBox/TráeloYa)? Registrar API
        </button>
      </div>

      {/* Tramo 1: Interno Estados Unidos */}
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
          1. Tramo interno en EE. UU. hasta Miami Hub (Peso facturable: {data?.billableWeightLb || weightLb} lb)
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 8 }}>
          {(data?.domesticQuotes || []).map((q, idx) => {
            const active = selectedDomestic?.carrier === q.carrier && selectedDomestic?.service === q.service;
            return (
              <button
                key={`${q.carrier}-${q.service}-${idx}`}
                type="button"
                onClick={() => setSelectedDomestic(q)}
                className="sl-panel"
                style={{
                  textAlign: "left",
                  padding: 10,
                  cursor: "pointer",
                  border: active ? "2px solid var(--brand)" : "1px solid var(--line)",
                  background: active ? "#eff6ff" : "#fff",
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 12.5 }}>
                  <Truck size={12} /> {q.carrier}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{q.service} · {q.etaDays}</div>
                <div style={{ fontWeight: 900, fontSize: 14, color: "var(--brand)", marginTop: 4 }}>
                  ${q.priceUsd.toFixed(2)} USD
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tramo 2: Courier desde Miami Hub hasta el país destino */}
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
          2. Elige tu courier desde Miami Hub hacia {destinationCountry}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 8 }}>
          {(data?.forwarders || []).map((f) => {
            const active = selectedForwarder?.id === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedForwarder(f)}
                className="sl-panel"
                style={{
                  textAlign: "left",
                  padding: 10,
                  cursor: "pointer",
                  border: active ? "2px solid #16a34a" : "1px solid var(--line)",
                  background: active ? "#f0fdf4" : "#fff",
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 12.5 }}>{f.carrier_name}</div>
                <div style={{ fontSize: 11, color: "var(--muted)" }}>{f.miami_hub_address || "Miami, FL 33166"}</div>
                <div style={{ fontWeight: 800, fontSize: 12.5, color: "#15803d", marginTop: 4 }}>
                  ~${Number(f.rate_per_lb_usd || 3.5).toFixed(2)} / lb
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ fontSize: 11.5, color: "var(--muted)", display: "flex", alignItems: "center", gap: 5 }}>
        <ShieldCheck size={13} color="#16a34a" />
        Tracking unificado UPS, FedEx y USPS + webhook para el courier seleccionado.
      </div>

      {/* Registro rápido de API para couriers */}
      {showRegisterModal && (
        <form onSubmit={handleRegisterCarrier} className="sl-panel sl-stack" style={{ gap: 8, background: "#f8fafc" }}>
          <strong style={{ fontSize: 13 }}>Alta API de Transportista (US / Miami Hub)</strong>
          <input
            type="text"
            required
            placeholder="Nombre (ej: CPX Box, QuickBox, TráeloYa)"
            value={regName}
            onChange={(e) => setRegName(e.target.value)}
            className="sl-input"
          />
          <input
            type="text"
            required
            placeholder="Dirección de tu casillero en Miami, FL 33166"
            value={regMiamiAddr}
            onChange={(e) => setRegMiamiAddr(e.target.value)}
            className="sl-input"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Tarifa estimada por libra (USD)"
            value={regRate}
            onChange={(e) => setRegRate(e.target.value)}
            className="sl-input"
          />
          <button type="submit" className="sl-btn sl-btn-primary">
            Generar credenciales API
          </button>
          {regResult?.credentials && (
            <div className="sl-alert sl-alert-ok" style={{ fontSize: 11.5, wordBreak: "break-all" }}>
              <div>
                <strong>API Key:</strong> <code>{regResult.credentials.apiKey}</code>
                <br />
                <strong>Webhook Secret:</strong> <code>{regResult.credentials.webhookSecret}</code>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
