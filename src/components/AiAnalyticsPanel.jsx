import React, { useMemo, useRef, useState } from "react";
import {
  BarChart3,
  TrendingUp,
  Sparkles,
  Radio,
  Heart,
  ShoppingBag,
  Tag,
  Clock,
  ShieldCheck,
  RefreshCw,
  Send,
  PlusCircle,
  CheckCircle2,
  Target,
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";

const SELLER_QUICK_GOALS = [
  "¿Qué duración de reloj y precio inicial me recomiendas para el próximo Live?",
  "¿Cómo aumentar pujas y retención en el chat en vivo?",
  "¿Qué categorías de mi catálogo tienen mejor potencial de margen?",
];

const BUYER_QUICK_GOALS = [
  "¿Cómo fijar mi puja máxima sin pagar de más con envío incluido?",
  "¿En qué categoría conviene usar Mejor oferta hoy?",
  "¿Cómo ahorrar usando envío combinado en una sesión Live?",
];

function buildLocalFallback(roleTab, stats, country, goal) {
  if (roleTab === "SELLER") {
    const recommendedTimerSeconds =
      stats.avgBaseUsd >= 150 ? 60 : stats.avgBaseUsd >= 40 ? 45 : 30;
    return {
      source: "local-analytics",
      headline: `Diagnóstico de vendedor en ${country.name} (${country.currency}) · Líder: ${stats.topCategory}`,
      summary: `Tienes ${stats.totalListings} lote(s) (${stats.liveCount} en modo Live), ${stats.activeBidsCount} lote(s) con pujas activas y valor promedio de ${formatCountryMoney(
        stats.avgBaseUsd,
        country
      )}.${goal ? ` Objetivo: "${goal}".` : ""}`,
      recommendedTimerSeconds,
      recommendedAntiSniping: true,
      insights: [
        `Reloj óptimo sugerido: ${recommendedTimerSeconds}s con anti-sniping (+10s) para evitar pujas bloqueadas en el último segundo.`,
        `Tu volumen potencial actual suma ${formatCountryMoney(
          stats.totalCatalogUsd,
          country
        )} con una demanda estimada en pujas de ${formatCountryMoney(
          stats.totalActiveBidsUsd,
          country
        )}.`,
        "Anuncia la custodia del pago hasta entrega confirmada (DELIVERED) y el video SHA-256 al iniciar cada lote para elevar conversión.",
      ],
      recommendedActions: [
        "Inicia tu Live con 2 lotes gancho de alta rotación y sube el ticket a partir del minuto 5.",
        "Fija en el chat flotante tu tarifa de envío combinado y tiempo de despacho POS.",
        "Activa Mejor oferta (mínimo 85%) en lotes sin pujas después de 48 horas.",
      ],
    };
  }

  const suggestedCapUsd =
    stats.avgWatchedUsd > 0
      ? Number((stats.avgWatchedUsd * 1.15).toFixed(2))
      : Number((stats.avgBaseUsd * 1.1).toFixed(2));

  return {
    source: "local-analytics",
    headline: `Analítica de comprador inteligente en ${country.name} (${country.currency})`,
    summary: `Sigues ${stats.watchlistCount} favorito(s), tienes ${stats.activeBidsCount} puja(s) registrada(s) y ${stats.offersCount} oferta(s) activas en el sistema.${
      goal ? ` Consulta: "${goal}".` : ""
    }`,
    recommendedMaxBidStrategy: `Fija un tope máximo cercano a ${formatCountryMoney(
      suggestedCapUsd,
      country
    )} incluyendo envío antes de los últimos 10 segundos del reloj.`,
    insights: [
      "Comprar 2 o más lotes del mismo vendedor en el mismo Live aprovecha el envío combinado con tope máximo.",
      "En lotes con Mejor oferta, proponer entre 82% y 88% del precio base suele generar aceptación o contraoferta rápida.",
      "Verifica el certificado SHA-256 y el estado DELIVERED en 'Mis compras' para mantener tu compra 100% respaldada.",
    ],
    recommendedActions: [
      "Agrega a favoritos los lotes antes del Live para comparar precios locales en tiempo real.",
      "Usa las preguntas rápidas del chat Live para confirmar medidas, condición y fecha de despacho.",
      "Revisa la categoría con más oferta para detectar precios base por debajo del promedio.",
    ],
  };
}

export default function AiAnalyticsPanel({
  country = {
    code: "GT",
    name: "Guatemala",
    flag: "🇬🇹",
    currency: "GTQ",
    symbol: "Q",
    rate: 7.8,
  },
  listings = [],
  activeBidByItem = {},
  watchlist = [],
  offers = [],
  logs = [],
  currentUser = null,
  accessState = null,
  apiUrl = "",
  onOpenLive,
  onOpenPublish,
  onSelectItem,
}) {
  const [roleTab, setRoleTab] = useState(
    accessState?.can_sell ? "SELLER" : "BUYER"
  );
  const [goalInput, setGoalInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [aiResultByRole, setAiResultByRole] = useState({
    SELLER: null,
    BUYER: null,
  });

  const abortRef = useRef(null);

  const stats = useMemo(() => {
    const safeListings = Array.isArray(listings) ? listings : [];
    const safeWatchlist = Array.isArray(watchlist) ? watchlist : [];
    const safeOffers = Array.isArray(offers) ? offers : [];
    const safeLogs = Array.isArray(logs) ? logs : [];

    const totalListings = safeListings.length;
    const liveListings = safeListings.filter(
      (item) =>
        item.status === "LIVE" ||
        String(item.mode || "").toLowerCase().includes("live")
    );
    const bestOfferListings = safeListings.filter(
      (item) =>
        item.allowsBestOffer ||
        String(item.mode || "").toLowerCase().includes("oferta")
    );

    const totalCatalogUsd = safeListings.reduce(
      (acc, item) => acc + (Number(item.basePriceUsd) || 0),
      0
    );
    const avgBaseUsd = totalListings > 0 ? totalCatalogUsd / totalListings : 0;

    const activeBidKeys = Object.keys(activeBidByItem || {});
    const totalActiveBidsUsd = activeBidKeys.reduce(
      (acc, id) => acc + (Number(activeBidByItem[id]) || 0),
      0
    );

    const watchedItems = safeListings.filter((item) =>
      safeWatchlist.includes(item.id)
    );
    const avgWatchedUsd =
      watchedItems.length > 0
        ? watchedItems.reduce(
            (acc, item) => acc + (Number(item.basePriceUsd) || 0),
            0
          ) / watchedItems.length
        : avgBaseUsd;

    const categoryMap = {};
    for (const item of safeListings) {
      const cat = item.category || "General";
      if (!categoryMap[cat]) {
        categoryMap[cat] = { name: cat, count: 0, totalUsd: 0 };
      }
      categoryMap[cat].count += 1;
      categoryMap[cat].totalUsd += Number(item.basePriceUsd) || 0;
    }

    const categoriesRanked = Object.values(categoryMap).sort(
      (a, b) => b.count - a.count || b.totalUsd - a.totalUsd
    );

    const topCategory = categoriesRanked[0]?.name || "Subasta Live";
    const purchasesCount = safeLogs.filter((l) =>
      ["PAGO_PAYPAL", "COBRO_LIVE_APROBADO", "RESERVA_PAYPAL"].includes(l.type)
    ).length;

    const bestOpportunities = [...safeListings]
      .sort((a, b) => (Number(a.basePriceUsd) || 0) - (Number(b.basePriceUsd) || 0))
      .slice(0, 4);

    return {
      totalListings,
      liveCount: liveListings.length,
      bestOfferCount: bestOfferListings.length,
      totalCatalogUsd,
      avgBaseUsd,
      activeBidsCount: activeBidKeys.length,
      totalActiveBidsUsd,
      watchlistCount: safeWatchlist.length,
      watchedItems,
      avgWatchedUsd,
      offersCount: safeOffers.length,
      purchasesCount,
      topCategory,
      categoriesRanked,
      bestOpportunities,
    };
  }, [listings, activeBidByItem, watchlist, offers, logs]);

  const currentAiResult = aiResultByRole[roleTab];

  async function runAnalyticsAi(customGoal = "") {
    const cleanGoal = String(customGoal || goalInput || "").trim();
    setErrorMsg("");

    const task = roleTab === "SELLER" ? "SELLER_ANALYTICS" : "BUYER_ANALYTICS";
    const payload =
      roleTab === "SELLER"
        ? {
            countryCode: country.code,
            currencyCode: country.currency,
            totalListings: stats.totalListings,
            liveListings: stats.liveCount,
            activeBidsCount: stats.activeBidsCount,
            offersCount: stats.offersCount,
            avgPriceUsd: Number(stats.avgBaseUsd.toFixed(2)),
            topCategory: stats.topCategory,
            goal: cleanGoal,
          }
        : {
            countryCode: country.code,
            currencyCode: country.currency,
            watchlistCount: stats.watchlistCount,
            activeBidsCount: stats.activeBidsCount,
            purchasesCount: stats.purchasesCount,
            offersSent: stats.offersCount,
            avgBaseUsd: Number(stats.avgWatchedUsd.toFixed(2)),
            favoriteCategory:
              stats.watchedItems[0]?.category || stats.topCategory,
            goal: cleanGoal,
          };

    if (!apiUrl || (!currentUser?.id && !currentUser?.email)) {
      const localRes = buildLocalFallback(roleTab, stats, country, cleanGoal);
      setAiResultByRole((prev) => ({ ...prev, [roleTab]: localRes }));
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    try {
      const headers = { "Content-Type": "application/json" };
      if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
      if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);

      const res = await fetch(`${apiUrl}/api/ai/assist`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({ task, payload }),
      });

      const rawText = await res.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }

      if (!res.ok) {
        const localRes = buildLocalFallback(roleTab, stats, country, cleanGoal);
        setAiResultByRole((prev) => ({ ...prev, [roleTab]: localRes }));
        setErrorMsg(
          data.error ||
            "Mostrando análisis heurístico local (tu cuenta aún no está aprobada en el backend o el servicio IA no respondió)."
        );
        return;
      }

      setAiResultByRole((prev) => ({
        ...prev,
        [roleTab]: data.result || buildLocalFallback(roleTab, stats, country, cleanGoal),
      }));
    } catch (err) {
      if (err?.name === "AbortError") return;
      const localRes = buildLocalFallback(roleTab, stats, country, cleanGoal);
      setAiResultByRole((prev) => ({ ...prev, [roleTab]: localRes }));
      setErrorMsg(`Sin conexión al backend IA (${err.message}). Se muestra diagnóstico local.`);
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    runAnalyticsAi(goalInput);
  }

  const quickGoals =
    roleTab === "SELLER" ? SELLER_QUICK_GOALS : BUYER_QUICK_GOALS;
  const maxCatCount = Math.max(
    1,
    ...(stats.categoriesRanked.map((c) => c.count) || [1])
  );

  return (
    <div className="sl-stack" style={{ gap: 20 }}>
      {/* Encabezado y selector de rol */}
      <section className="sl-panel sl-stack" style={{ gap: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <p className="sl-card-cat" style={{ color: "var(--brand)" }}>
              Inteligencia Artificial · {country.flag} {country.name} (
              {country.currency})
            </p>
            <h1 className="sl-section-title" style={{ margin: "4px 0" }}>
              Centro de Analítica IA para Vendedores y Compradores
            </h1>
            <p className="sl-section-sub" style={{ margin: 0 }}>
              Métricas en vivo en <strong>{country.currency}</strong> y
              recomendaciones accionables para subastas Live, precios y ofertas.
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => {
                setRoleTab("SELLER");
                setErrorMsg("");
              }}
              className={`sl-btn ${
                roleTab === "SELLER" ? "sl-btn-primary" : "sl-btn-light"
              }`}
            >
              <TrendingUp size={15} />
              Analítica Vendedor
            </button>
            <button
              type="button"
              onClick={() => {
                setRoleTab("BUYER");
                setErrorMsg("");
              }}
              className={`sl-btn ${
                roleTab === "BUYER" ? "sl-btn-primary" : "sl-btn-light"
              }`}
            >
              <ShoppingBag size={15} />
              Analítica Comprador
            </button>
          </div>
        </div>

        {/* KPIs principales */}
        {roleTab === "SELLER" ? (
          <div className="sl-grid-3" style={{ gap: 12 }}>
            <div
              className="sl-panel"
              style={{ padding: 14, background: "var(--surface-soft)" }}
            >
              <div className="sl-card-meta">Lotes activos / Live</div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>
                {stats.totalListings}{" "}
                <span style={{ fontSize: 13, color: "var(--live)" }}>
                  ({stats.liveCount} Live)
                </span>
              </div>
              <div className="sl-card-meta" style={{ marginTop: 4 }}>
                {stats.bestOfferCount} aceptan Mejor oferta
              </div>
            </div>

            <div
              className="sl-panel"
              style={{ padding: 14, background: "var(--surface-soft)" }}
            >
              <div className="sl-card-meta">Valor promedio por lote</div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>
                {formatCountryMoney(stats.avgBaseUsd, country)}
              </div>
              <div className="sl-card-meta" style={{ marginTop: 4 }}>
                Catálogo total: {formatCountryMoney(stats.totalCatalogUsd, country)}
              </div>
            </div>

            <div
              className="sl-panel"
              style={{ padding: 14, background: "var(--surface-soft)" }}
            >
              <div className="sl-card-meta">Tracción actual (Pujas y Ofertas)</div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>
                {stats.activeBidsCount} pujas · {stats.offersCount} ofertas
              </div>
              <div className="sl-card-meta" style={{ marginTop: 4 }}>
                Categoría líder: <strong>{stats.topCategory}</strong>
              </div>
            </div>
          </div>
        ) : (
          <div className="sl-grid-3" style={{ gap: 12 }}>
            <div
              className="sl-panel"
              style={{ padding: 14, background: "var(--surface-soft)" }}
            >
              <div className="sl-card-meta">Favoritos en seguimiento</div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>
                <Heart
                  size={18}
                  color="#e11d48"
                  fill="#e11d48"
                  style={{ display: "inline", marginRight: 6 }}
                />
                {stats.watchlistCount}
              </div>
              <div className="sl-card-meta" style={{ marginTop: 4 }}>
                Ticket promedio seguido:{" "}
                {formatCountryMoney(stats.avgWatchedUsd, country)}
              </div>
            </div>

            <div
              className="sl-panel"
              style={{ padding: 14, background: "var(--surface-soft)" }}
            >
              <div className="sl-card-meta">Pujas activas y compras</div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>
                {stats.activeBidsCount} pujas · {stats.purchasesCount} compras
              </div>
              <div className="sl-card-meta" style={{ marginTop: 4 }}>
                Ofertas en negociación: {stats.offersCount}
              </div>
            </div>

            <div
              className="sl-panel"
              style={{ padding: 14, background: "var(--surface-soft)" }}
            >
              <div className="sl-card-meta">Protección activa</div>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 900,
                  marginTop: 6,
                  color: "var(--accent)",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <ShieldCheck size={18} />
                Custodia + SHA-256
              </div>
              <div className="sl-card-meta" style={{ marginTop: 4 }}>
                Fondos liberados al confirmar entrega (DELIVERED)
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Copiloto IA + Consulta personalizada */}
      <div className="sl-grid-2" style={{ gap: 20 }}>
        <section className="sl-panel sl-stack" style={{ gap: 12 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <div>
              <p className="sl-card-cat" style={{ color: "var(--accent)" }}>
                <Sparkles size={13} style={{ display: "inline", marginRight: 4 }} />
                Asesor IA ({roleTab === "SELLER" ? "Vendedor" : "Comprador"})
              </p>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
                {roleTab === "SELLER"
                  ? "Optimiza tus subastas Live y precios"
                  : "Planifica tu puja máxima y ahorro"}
              </h2>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => runAnalyticsAi("")}
              className="sl-btn sl-btn-primary"
            >
              <RefreshCw size={14} />
              {loading ? "Analizando..." : "Generar diagnóstico IA"}
            </button>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {quickGoals.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => {
                  setGoalInput(q);
                  runAnalyticsAi(q);
                }}
                className="sl-btn sl-btn-light"
                style={{ fontSize: 11.5, padding: "6px 10px" }}
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleFormSubmit}
            style={{ display: "flex", gap: 8, alignItems: "center" }}
          >
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder={
                roleTab === "SELLER"
                  ? "Pregunta sobre reloj de puja, ticket, horarios o chat Live..."
                  : "Pregunta sobre estrategia de puja, contraoferta o envío combinado..."
              }
              className="sl-input"
              style={{ flex: 1 }}
            />
            <button
              type="submit"
              disabled={loading}
              className="sl-btn sl-btn-dark"
            >
              <Send size={14} />
              Consultar
            </button>
          </form>

          {errorMsg && (
            <div
              className="sl-panel"
              style={{
                padding: 10,
                background: "#fffbeb",
                borderColor: "#fcd34d",
                color: "#92400e",
                fontSize: 12,
              }}
            >
              {errorMsg}
            </div>
          )}

          {currentAiResult ? (
            <div
              className="sl-panel sl-stack"
              style={{
                padding: 14,
                background: "#eff6ff",
                borderColor: "#bfdbfe",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <strong style={{ fontSize: 14, color: "#1e3a8a" }}>
                  {currentAiResult.headline || "Diagnóstico IA SubastaLatam"}
                </strong>
                <span className="sl-currency-pill">
                  Motor: {currentAiResult.source || "ia"}
                </span>
              </div>

              {currentAiResult.summary && (
                <p style={{ margin: 0, fontSize: 13, color: "#1e293b" }}>
                  {currentAiResult.summary}
                </p>
              )}

              {roleTab === "SELLER" && currentAiResult.recommendedTimerSeconds && (
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    fontSize: 12,
                  }}
                >
                  <span className="sl-currency-pill">
                    <Clock size={12} />
                    Reloj sugerido: {currentAiResult.recommendedTimerSeconds}s
                  </span>
                  <span className="sl-currency-pill">
                    Anti-sniping:{" "}
                    {currentAiResult.recommendedAntiSniping
                      ? "Activado (+10s)"
                      : "Opcional"}
                  </span>
                </div>
              )}

              {roleTab === "BUYER" && currentAiResult.recommendedMaxBidStrategy && (
                <div
                  className="sl-panel"
                  style={{
                    padding: 10,
                    background: "#ffffff",
                    borderColor: "#bfdbfe",
                    fontSize: 12.5,
                  }}
                >
                  <Target
                    size={14}
                    style={{ display: "inline", marginRight: 6, color: "#1d4ed8" }}
                  />
                  <strong>Estrategia sugerida:</strong>{" "}
                  {currentAiResult.recommendedMaxBidStrategy}
                </div>
              )}

              {Array.isArray(currentAiResult.insights) &&
                currentAiResult.insights.length > 0 && (
                  <div className="sl-stack" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 12.5 }}>Hallazgos clave</strong>
                    {currentAiResult.insights.map((line, idx) => (
                      <div
                        key={idx}
                        style={{
                          fontSize: 12.5,
                          display: "flex",
                          gap: 6,
                          alignItems: "flex-start",
                        }}
                      >
                        <BarChart3
                          size={14}
                          color="#1d4ed8"
                          style={{ marginTop: 2 }}
                        />
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                )}

              {Array.isArray(currentAiResult.recommendedActions) &&
                currentAiResult.recommendedActions.length > 0 && (
                  <div className="sl-stack" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 12.5 }}>Acciones recomendadas</strong>
                    {currentAiResult.recommendedActions.map((act, idx) => (
                      <div
                        key={idx}
                        style={{
                          fontSize: 12.5,
                          display: "flex",
                          gap: 6,
                          alignItems: "flex-start",
                        }}
                      >
                        <CheckCircle2
                          size={14}
                          color="#059669"
                          style={{ marginTop: 2 }}
                        />
                        <span>{act}</span>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          ) : (
            <div
              className="sl-panel"
              style={{
                padding: 14,
                background: "var(--surface-soft)",
                fontSize: 12.5,
                color: "var(--muted)",
              }}
            >
              Pulsa <strong>Generar diagnóstico IA</strong> o selecciona una
              consulta rápida para recibir recomendaciones personalizadas en{" "}
              <strong>{country.currency}</strong>.
            </div>
          )}
        </section>

        {/* Distribución por categoría y oportunidades */}
        <section className="sl-panel sl-stack" style={{ gap: 14 }}>
          <div>
            <p className="sl-card-cat">Panorama del mercado · {country.code}</p>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
              {roleTab === "SELLER"
                ? "Distribución del catálogo por categoría"
                : "Lotes destacados y oportunidades de puja"}
            </h2>
          </div>

          <div className="sl-stack" style={{ gap: 10 }}>
            {stats.categoriesRanked.slice(0, 6).map((cat) => {
              const pct = Math.max(
                10,
                Math.round((cat.count / maxCatCount) * 100)
              );
              return (
                <div key={cat.name} className="sl-stack" style={{ gap: 4 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 12.5,
                    }}
                  >
                    <strong>{cat.name}</strong>
                    <span className="sl-card-meta">
                      {cat.count} lote(s) · Prom.{" "}
                      {formatCountryMoney(cat.totalUsd / cat.count, country)}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: "var(--line)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: "100%",
                        borderRadius: 999,
                        background:
                          "linear-gradient(90deg, var(--brand), var(--accent))",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div
            style={{
              borderTop: "1px solid var(--line)",
              paddingTop: 12,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <strong style={{ fontSize: 13 }}>
              <Tag size={13} style={{ display: "inline", marginRight: 6 }} />
              Accesos rápidos recomendados
            </strong>

            {stats.bestOpportunities.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--line)",
                  background: "var(--surface-soft)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  fontSize: 12,
                }}
              >
                <div>
                  <strong>{item.title}</strong>
                  <div className="sl-card-meta">
                    {item.category} ·{" "}
                    <strong>
                      {formatCountryMoney(
                        activeBidByItem[item.id] || item.basePriceUsd,
                        country
                      )}
                    </strong>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {onSelectItem && (
                    <button
                      type="button"
                      onClick={() => onSelectItem(item.id)}
                      className="sl-btn sl-btn-light"
                      style={{ padding: "6px 10px", fontSize: 11.5 }}
                    >
                      Ver
                    </button>
                  )}
                  {onOpenLive && (
                    <button
                      type="button"
                      onClick={() => onOpenLive(item.id)}
                      className="sl-btn sl-btn-live"
                      style={{ padding: "6px 10px", fontSize: 11.5 }}
                    >
                      <Radio size={12} />
                      Live
                    </button>
                  )}
                </div>
              </div>
            ))}

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
              {onOpenLive && (
                <button
                  type="button"
                  onClick={() => onOpenLive()}
                  className="sl-btn sl-btn-live"
                >
                  <Radio size={14} />
                  Ir a SubastaLatam Live
                </button>
              )}
              {roleTab === "SELLER" && onOpenPublish && (
                <button
                  type="button"
                  onClick={onOpenPublish}
                  className="sl-btn sl-btn-dark"
                >
                  <PlusCircle size={14} />
                  Publicar nuevo lote
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
