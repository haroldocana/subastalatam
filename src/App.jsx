import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  Radio,
  Heart,
  ArrowLeft,
  Wallet,
  PlusCircle,
  UserPlus,
  Truck,
  Headphones,
  LayoutDashboard,
  Globe,
  ShieldCheck,
  CheckCircle2,
  Building2,
  Sparkles,
  Crown,
  MessageSquare,
  History,
  Lock,
  PackageCheck,
  BarChart3,
  LogIn,
  LogOut,
  KeyRound,
  RefreshCw,
  Upload,
  Image as ImageIcon,
  X,
  Share2,
} from "lucide-react";
import {
  COUNTRIES,
  CATEGORIES,
  INITIAL_LISTINGS,
  INITIAL_CARRIERS,
  PLATFORM_POLICIES,
  formatCountryMoney,
  getCategoryImage,
} from "./data/catalogData";
import {
  SUBSCRIPTION_PLANS,
  buildTransactionClauses,
} from "./data/legalClausesByCountry";
import LegalTermsGate from "./components/LegalTermsGate";
import RentalAndRealEstate from "./components/RentalAndRealEstate";
import CarrierRegistration from "./components/CarrierRegistration";
import SupportAndLogs from "./components/SupportAndLogs";
import LiveWonModal from "./components/LiveWonModal";
import AdminTrackingConsole from "./components/AdminTrackingConsole";
import BuyerPurchasesTracking from "./components/BuyerPurchasesTracking";
import SubastaLatamLiveStage from "./components/SubastaLatamLiveStage";
import HighValueLiveStage from "./components/HighValueLiveStage";
import AiSellerAdminStudio from "./components/AiSellerAdminStudio";
import AiAnalyticsPanel from "./components/AiAnalyticsPanel";
import AdminAnalyticsConsole from "./components/AdminAnalyticsConsole";
import SecurityAccountPanel from "./components/SecurityAccountPanel";
import AffiliateCreatorStudio from "./components/AffiliateCreatorStudio";
import WalletPowerPanel from "./components/WalletPowerPanel";
import AdminLocalPaymentsConsole from "./components/AdminLocalPaymentsConsole";
import LocalPaymentsCheckoutBox from "./components/LocalPaymentsCheckoutBox";
import CookieConsentBanner from "./components/CookieConsentBanner";
import UsToMiamiShippingSelector from "./components/UsToMiamiShippingSelector";
import DualLegOrderPanorama from "./components/DualLegOrderPanorama";
import SellerDispatchCard from "./components/SellerDispatchCard";
import CarrierSettlementConsole from "./components/CarrierSettlementConsole";
import FeedbackModal from "./components/FeedbackModal";
import { AdminVehicleExpedientsPanel } from "./components/AdminVehicleExpedientsPanel";
import { VehicleImportTermsModal } from "./components/VehicleImportTermsModal";
import {
  getCookieConsent,
  trackMarketingEvent,
} from "./utils/marketingPixels";
import { flushProofQueue, listPendingProofs } from "./utils/proofQueue";
import {
  getAuthToken,
  setAuthToken,
  clearAuthToken,
  onAuthExpired,
  installAuthFetchInterceptor,
  buildAuthHeaders as buildJwtHeaders,
} from "./utils/authSession";

const API_URL = (import.meta.env.VITE_API_URL || "https://subastalatam-api.onrender.com").replace(/\/+$/, "");
const DEFAULT_ADMIN_EMAIL = "haroldocana@comptech.lat";
const ADMIN_EMAILS = [
  "haroldocana@comptech.lat",
  "harold.ocana@gmail.com",
];
const PENDING_PAYPAL_ORDER_KEY = "subastalatam_pending_paypal_order";
const ATTRIBUTION_STORAGE_KEY = "subastalatam_attribution_v1";
const ATTRIBUTION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 días de atribución de creador
const SESSION_KEY_STORAGE = "subastalatam_session_key_v1";

// Instala el interceptor JWT una sola vez para toda la app y subcomponentes
installAuthFetchInterceptor(API_URL);

function getOrCreateSessionKey() {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY_STORAGE);
    if (existing) return existing;
    const created = `sl_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    sessionStorage.setItem(SESSION_KEY_STORAGE, created);
    return created;
  } catch {
    return "";
  }
}

function normalizeReferralCodeClient(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 24);
}

function readSavedAttribution() {
  try {
    const raw = localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (parsed.expiresAt && Date.now() > Number(parsed.expiresAt))) {
      localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
      return null;
    }
    return {
      referralCode: normalizeReferralCodeClient(parsed.referralCode || ""),
      utmSource: String(parsed.utmSource || "").trim().slice(0, 80),
      utmMedium: String(parsed.utmMedium || "").trim().slice(0, 80),
      utmCampaign: String(parsed.utmCampaign || "").trim().slice(0, 120),
      expiresAt: parsed.expiresAt || Date.now() + ATTRIBUTION_TTL_MS,
    };
  } catch {
    return null;
  }
}

function saveAttribution(next) {
  const cleaned = {
    referralCode: normalizeReferralCodeClient(next?.referralCode || ""),
    utmSource: String(next?.utmSource || "").trim().slice(0, 80),
    utmMedium: String(next?.utmMedium || "").trim().slice(0, 80),
    utmCampaign: String(next?.utmCampaign || "").trim().slice(0, 120),
    savedAt: Date.now(),
    expiresAt: Date.now() + ATTRIBUTION_TTL_MS,
  };
  try {
    if (
      cleaned.referralCode ||
      cleaned.utmSource ||
      cleaned.utmMedium ||
      cleaned.utmCampaign
    ) {
      localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(cleaned));
    }
  } catch {
    // Sin acceso a localStorage
  }
  return cleaned;
}

const INITIAL_ACCESS_STATE = {
  can_enter_platform: false,
  can_interact: false,
  can_buy: false,
  can_sell: false,
  can_broadcast_live: false,
  can_transport: false,
  account_status: "PENDING_REGISTRATION",
  security_hold: false,
};

const SELLER_PLANS = [
  {
    code: SUBSCRIPTION_PLANS.SELLER_BASIC.id,
    name: SUBSCRIPTION_PLANS.SELLER_BASIC.label,
    priceUsd: SUBSCRIPTION_PLANS.SELLER_BASIC.monthlyFeeUsd,
    commissionRatePercent: SUBSCRIPTION_PLANS.SELLER_BASIC.commissionRatePercent,
    commissionDiscountPercent:
      SUBSCRIPTION_PLANS.SELLER_BASIC.commissionDiscountPercent,
    maxActiveAuctions: 10,
    allowsLive: false,
    description:
      "Hasta 10 subastas activas, comisión reducida y cobros con PayPal.",
  },
  {
    code: SUBSCRIPTION_PLANS.SELLER_LIVE_PRO.id,
    name: SUBSCRIPTION_PLANS.SELLER_LIVE_PRO.label,
    priceUsd: SUBSCRIPTION_PLANS.SELLER_LIVE_PRO.monthlyFeeUsd,
    commissionRatePercent: SUBSCRIPTION_PLANS.SELLER_LIVE_PRO.commissionRatePercent,
    commissionDiscountPercent:
      SUBSCRIPTION_PLANS.SELLER_LIVE_PRO.commissionDiscountPercent,
    maxActiveAuctions: 50,
    allowsLive: true,
    description:
      "Hasta 50 subastas activas, transmisión en SubastaLatam Live, menor comisión y soporte.",
  },
];

function resolveListingImageUrl(rawUrl, categorySlug = "Ropa y Moda") {
  const clean = String(rawUrl || "").trim();
  if (!clean) return getCategoryImage(categorySlug);
  if (clean.startsWith("/api/") && API_URL) {
    return `${API_URL.replace(/\/+$/, "")}${clean}`;
  }
  return clean;
}

function getUserDisplayName(user) {
  if (!user) return "";
  const raw = user.name || user.full_name || user.email || "";
  return String(raw).trim();
}

function normalizeUserObject(user, fallback = {}) {
  if (!user && !fallback) return null;
  const merged = { ...(fallback || {}), ...(user || {}) };
  const displayName = merged.name || merged.full_name || merged.email || "Usuario";
  return {
    ...merged,
    name: String(displayName).trim(),
  };
}

function extractAccessFromUser(user) {
  if (!user) return { ...INITIAL_ACCESS_STATE };
  const isAdmin =
    String(user.role_type || "").toUpperCase() === "ADMIN" ||
    ADMIN_EMAILS.includes(String(user.email || "").toLowerCase());
  return {
    can_enter_platform: isAdmin || Boolean(user.can_enter_platform),
    can_interact: isAdmin || Boolean(user.can_interact),
    can_buy: isAdmin || Boolean(user.can_buy),
    can_sell: isAdmin || Boolean(user.can_sell),
    can_broadcast_live: isAdmin || Boolean(user.can_broadcast_live),
    can_transport: isAdmin || Boolean(user.can_transport),
    account_status: isAdmin
      ? "APPROVED"
      : user.account_status || "PENDING_ADMIN_REVIEW",
    security_hold: isAdmin ? false : Boolean(user.security_hold),
  };
}

function resolveFeeCategoryId(category = "", mode = "", status = "") {
  const cat = String(category || "").toLowerCase();
  const m = String(mode || "").toLowerCase();
  const s = String(status || "").toUpperCase();
  const isRental =
    m.includes("alquiler") || cat.includes("alquiler") || cat.includes("playa");

  if (/veh[ií]culo|auto|moto/.test(cat)) {
    return isRental ? "VEHICLE_RENTAL" : "VEHICLE_SALE";
  }
  if (/casa|inmueble|propiedad|bienes ra[ií]ces|terreno/.test(cat)) {
    return isRental ? "REAL_ESTATE_RENTAL" : "REAL_ESTATE_SALE";
  }
  if (s === "LIVE" || m.includes("live") || m.includes("subasta")) {
    return "LIVE_AUCTION";
  }
  return "CATALOG_ITEM";
}

function resolveOperationType(item) {
  if (!item) return "AUCTION_PURCHASE";
  const catId = resolveFeeCategoryId(item.category, item.mode, item.status);
  if (
    Number(item.depositUsd || 0) > 0 ||
    String(item.mode || "").toLowerCase().includes("alquiler") ||
    catId === "REAL_ESTATE_SALE" ||
    catId === "REAL_ESTATE_RENTAL"
  ) {
    return "DEPOSIT_RESERVATION";
  }
  return "AUCTION_PURCHASE";
}

function resolveSaleChannel(item) {
  if (!item) return "FIXED_PRICE";
  const mode = String(item.mode || "").toLowerCase();
  const status = String(item.status || "").toUpperCase();
  if (status === "LIVE" || item.isLiveAuction || mode.includes("live")) return "LIVE";
  if (mode.includes("alquiler")) return "RENTAL";
  if (mode.includes("subasta")) return "AUCTION";
  if (mode.includes("oferta")) return "OFFER";
  return "FIXED_PRICE";
}

function mapRoleTypeToLegalRole(roleType) {
  const r = String(roleType || "BUYER").toUpperCase();
  if (r === "SELLER_BASIC" || r === "SELLER_LIVE_PRO" || r === "SELLER") {
    return "SELLER";
  }
  if (r === "LOGISTICS_PROVIDER") return "LOGISTICS_PROVIDER";
  if (r === "ADMIN") return "ADMIN";
  return "BUYER";
}

function mapDbListingToUi(row, fallbackCountry) {
  const rowCountry =
    COUNTRIES[String(row.country_code || "").toUpperCase()] ||
    fallbackCountry ||
    COUNTRIES.GT;
  const currency = String(
    row.currency_code || rowCountry.currency || "USD"
  ).toUpperCase();
  const divisor = currency === "USD" ? 1 : Number(rowCountry.rate || 1);

  const rawPrice = Number(row.current_bid_amount ?? row.price ?? row.starting_bid ?? 0);
  const rawShip = Number(row.shipping_amount ?? 0);
  const rawDeposit = Number(row.deposit_amount ?? 0);
  const rawMinOffer =
    row.min_counter_offer_amount ?? row.min_offer_amount ?? null;

  const modeLabel =
    row.mode_label ||
    (row.is_live_auction
      ? "Subasta / Live"
      : row.listing_format === "BEST_OFFER"
      ? "Mejor oferta"
      : row.listing_format === "BUY_IT_NOW_AND_OFFER"
      ? "Compra directa y Mejor oferta"
      : "Venta directa");

  const statusNormalized = row.is_live_auction
    ? "LIVE"
    : String(row.status || "ACTIVE").toUpperCase() === "ACTIVE"
    ? "DISPONIBLE"
    : String(row.status || "DISPONIBLE").toUpperCase();

  return {
    id: `db-${row.id}`,
    dbId: Number(row.id),
    itemCode: row.item_code || `SL-${row.id}`,
    sellerUserId: row.seller_user_id ? Number(row.seller_user_id) : null,
    countryCode: rowCountry.code,
    title: row.title || `Lote #${row.id}`,
    category: row.category_slug || "Ropa y Moda",
    mode: modeLabel,
    listingFormat: row.listing_format || "BUY_IT_NOW",
    allowsBestOffer: Boolean(row.allows_best_offer || row.allow_counter_offer),
    minOfferUsd:
      rawMinOffer !== null && Number.isFinite(Number(rawMinOffer))
        ? Number(rawMinOffer) / divisor
        : null,
    condition: row.condition_label || "Disponible",
    brand: row.brand || "Vendedor Verificado",
    materialOrSpec:
      row.spec_text ||
      row.description ||
      `Publicado en ${rowCountry.name} (${currency})`,
    locationText: `Cobertura ${rowCountry.name}`,
    basePriceUsd: Number.isFinite(rawPrice) ? rawPrice / divisor : 0,
    shippingUsd: Number.isFinite(rawShip) ? rawShip / divisor : 0,
    depositUsd: Number.isFinite(rawDeposit) ? rawDeposit / divisor : 0,
    bidsCount: Number(row.bids_count || 0),
    timeLeft: row.auction_ends_at
      ? `Cierra ${new Date(row.auction_ends_at).toLocaleDateString("es-419")}`
      : row.is_live_auction
      ? "En vivo"
      : "Disponible",
    status: statusNormalized,
    isLiveAuction: Boolean(row.is_live_auction),
    auctionEndsAt: row.auction_ends_at || null,
    auctionLocked: Boolean(row.auction_locked),
    paypalAccount: row.paypal_account || rowCountry.paypalAccount,
    image: resolveListingImageUrl(
      row.image_url,
      row.category_slug || "Ropa y Moda"
    ),
  };
}

function getLiveViewerCount(item, countsMap = {}) {
  if (!item) return 1;
  const key = String(item.dbId || item.id || "");
  if (countsMap && Number.isFinite(Number(countsMap[key]))) {
    return Math.max(1, Number(countsMap[key]));
  }
  const seed = Number(item.dbId || 0) || key.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  const bidsBonus = Number(item.bidsCount || 0) * 3;
  return Math.max(4, ((seed * 11) % 68) + bidsBonus);
}

export default function App() {
  const [countryCode, setCountryCode] = useState("GT");
  const [view, setView] = useState("marketplace");

  // Atribución de Creadores (?ref=CODIGO) + UTM persistida por 30 días + Opt-in ARCO
  const [attribution, setAttribution] = useState(() => readSavedAttribution());
  const [regPrivacyOptIn, setRegPrivacyOptIn] = useState(true);
  const [regMarketingOptIn, setRegMarketingOptIn] = useState(false);
  const [showCookieSettings, setShowCookieSettings] = useState(false);

  // En producción (cuando VITE_API_URL está configurado) arrancamos limpios sin datos demo mezclados
  const [runtimeConfig, setRuntimeConfig] = useState({
    productionCleanMode: Boolean(API_URL),
    allowDemoFallback: !API_URL,
    paypalEnv: "sandbox",
  });
  const [listingsLoading, setListingsLoading] = useState(Boolean(API_URL));
  const [listingsError, setListingsError] = useState("");
  const [showAllCountriesCatalog, setShowAllCountriesCatalog] = useState(false);
  const [hoveredLiveItemId, setHoveredLiveItemId] = useState(null);
  const [liveViewerCounts, setLiveViewerCounts] = useState({});
  const [liveLobbyCategory, setLiveLobbyCategory] = useState("Todos");

  const [listings, setListings] = useState(() =>
    API_URL ? [] : INITIAL_LISTINGS
  );
  const [carriers, setCarriers] = useState(() =>
    API_URL ? [] : INITIAL_CARRIERS
  );
  const [selectedCarrierId, setSelectedCarrierId] = useState(() =>
    API_URL ? "" : INITIAL_CARRIERS[0]?.id || ""
  );
  const [selectedItemId, setSelectedItemId] = useState(() =>
    API_URL ? "" : INITIAL_LISTINGS[0]?.id || ""
  );

  // Filtros avanzados del catálogo
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [selectedFormatFilter, setSelectedFormatFilter] = useState("ALL");
  const [selectedConditionFilter, setSelectedConditionFilter] = useState("ALL");
  const [maxPriceLocalFilter, setMaxPriceLocalFilter] = useState("");
  const [watchlist, setWatchlist] = useState([]);

  // Subasta en vivo, chat interactivo y cobro automático al ganador
  const [activeBidByItem, setActiveBidByItem] = useState({});
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [liveChatMessages, setLiveChatMessages] = useState([]);
  const [wonModalData, setWonModalData] = useState(null);
  const [proofStatusText, setProofStatusText] = useState("");

  // Mejor oferta, contraoferta y bitácora
  const [offerAmountInput, setOfferAmountInput] = useState("");
  const [offerQtyInput, setOfferQtyInput] = useState("1");
  const [offerMsgInput, setOfferMsgInput] = useState("");
  const [offerFeedback, setOfferFeedback] = useState("");
  const [offersList, setOffersList] = useState([]);
  const [activeOfferTimeline, setActiveOfferTimeline] = useState(null);
  const [counterAmountInput, setCounterAmountInput] = useState("");
  const [counterNoteInput, setCounterNoteInput] = useState("");

  // Asistencia con IA (/api/ai/assist)
  const [aiLoadingTask, setAiLoadingTask] = useState("");
  const [aiDraftResult, setAiDraftResult] = useState(null);
  const [aiOfferResult, setAiOfferResult] = useState(null);
  const [aiFraudByApp, setAiFraudByApp] = useState({});

  // Autenticación real (JWT), recuperación de contraseña y compuertas de acceso
  const [currentUser, setCurrentUser] = useState(null);
  const [isAdminSession, setIsAdminSession] = useState(false);
  const [accessState, setAccessState] = useState(INITIAL_ACCESS_STATE);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const hasPaymentMethod = isAdminSession || paymentMethods.length > 0;

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regPasswordConfirm, setRegPasswordConfirm] = useState("");
  const [regRoleType, setRegRoleType] = useState("BUYER");
  const [regTaxId, setRegTaxId] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPaypal, setRegPaypal] = useState("");
  const [regAddress, setRegAddress] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);

  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const [paymentRefInput, setPaymentRefInput] = useState("");
  const [paymentProviderInput, setPaymentProviderInput] = useState("PAYPAL");
  const [isConnectingPayPal, setIsConnectingPayPal] = useState(false);
  const [showCardVaultForm, setShowCardVaultForm] = useState(false);
  const [cardGatewayInput, setCardGatewayInput] = useState("RECURRENTE_VAULT");
  const [cardBrandInput, setCardBrandInput] = useState("VISA");
  const [cardLast4Input, setCardLast4Input] = useState("");
  const [cardExpMonthInput, setCardExpMonthInput] = useState("");
  const [cardExpYearInput, setCardExpYearInput] = useState("");
  const [cardVaultTokenInput, setCardVaultTokenInput] = useState("");
  const [isSavingCardVault, setIsSavingCardVault] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");

  // Admin: solicitudes de incorporación antifraude
  const [applications, setApplications] = useState([]);
  const [adminNotesByApp, setAdminNotesByApp] = useState({});
  const [forceOverrideByApp, setForceOverrideByApp] = useState({});
  const [adminFeedback, setAdminFeedback] = useState("");

  // Admin: configuración dinámica de facturación, comisiones e impuesto local
  const [billingSettings, setBillingSettings] = useState({
    local_commission_pct: 5,
    us_commission_pct: 5,
    us_invoice_fee_pct: 3,
    us_local_tax_pct: 12,
    tax_name: "IVA",
  });
  const [billingSaving, setBillingSaving] = useState(false);
  const [billingFeedback, setBillingFeedback] = useState("");
  const [billingPreviewInput, setBillingPreviewInput] = useState({
    itemAmount: 100,
    shippingAmount: 15,
    originCountryCode: "US",
    shippingMode: "US_TO_GT",
  });
  const [billingPreviewResult, setBillingPreviewResult] = useState(null);

  // Suscripciones para clientes subastadores
  const [subEmail, setSubEmail] = useState("");
  const [subFullName, setSubFullName] = useState("");
  const [selectedSubPlanCode, setSelectedSubPlanCode] = useState(
    SUBSCRIPTION_PLANS.SELLER_BASIC.id
  );
  const [subStatusMessage, setSubStatusMessage] = useState("");
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [subscriptionAccess, setSubscriptionAccess] = useState({
    canCreateAuction: false,
    status: "NONE",
    planCode: null,
    allowsLive: false,
  });

  // Alta de publicación con subida real de foto a Wasabi S3
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Ropa y Moda");
  const [newMode, setNewMode] = useState("Subasta / Live");
  const [newCondition, setNewCondition] = useState("Nuevo con etiquetas");
  const [newBrand, setNewBrand] = useState("");
  const [newSpec, setNewSpec] = useState("");
  const [newPriceLocal, setNewPriceLocal] = useState("");
  const [newMinOfferLocal, setNewMinOfferLocal] = useState("");
  const [newShippingLocal, setNewShippingLocal] = useState("0");
  const [newPaypalAccount, setNewPaypalAccount] = useState("");
  const [uploadedImageUrl, setUploadedImageUrl] = useState("");
  const [uploadedImageKey, setUploadedImageKey] = useState("");
  const [uploadedImageSha, setUploadedImageSha] = useState("");
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [publishSuccess, setPublishSuccess] = useState("");

  // Checkout PayPal REAL (Orders v2 create + return capture + escrow)
  const [checkoutAmountUsd, setCheckoutAmountUsd] = useState(null);
  const [checkoutShippingAddress, setCheckoutShippingAddress] = useState("");
  const [billingSameAsShipping, setBillingSameAsShipping] = useState(true);
  const [checkoutBillingFullName, setCheckoutBillingFullName] = useState("");
  const [checkoutBillingTaxId, setCheckoutBillingTaxId] = useState("CF");
  const [checkoutBillingAddress, setCheckoutBillingAddress] = useState("");
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [acceptedPublishLegal, setAcceptedPublishLegal] = useState(false);
  const [acceptedSubLegal, setAcceptedSubLegal] = useState(false);
  const [acceptedRegLegal, setAcceptedRegLegal] = useState(false);
  const [acceptedOfferLegal, setAcceptedOfferLegal] = useState(false);
  const [lastLegalConsent, setLastLegalConsent] = useState(null);
  const [isProcessingPayPal, setIsProcessingPayPal] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [paypalReceipt, setPaypalReceipt] = useState(null);
  const [checkoutPaymentMethod, setCheckoutPaymentMethod] = useState("PAYPAL");

  // Soporte y bitácoras (limpios en producción)
  const [tickets, setTickets] = useState([]);
  const [logs, setLogs] = useState([]);
  // Envío US -> Miami Hub (33166) -> País destino & Tracking Dual-Leg
  const [usMiamiShipping, setUsMiamiShipping] = useState(null);
  const [ordersDualLeg, setOrdersDualLeg] = useState([]);
  const [orderRoleView, setOrderRoleView] = useState("BUYER");
  const [trackingByOrderId, setTrackingByOrderId] = useState({});
  const [feedbackTargetOrder, setFeedbackTargetOrder] = useState(null);

  const country = COUNTRIES[countryCode] || COUNTRIES.GT;

  const normalizedRole = String(
    currentUser?.role_type || currentUser?.role || "BUYER"
  ).toUpperCase();
  const isSellerRole =
    Boolean(currentUser) &&
    !isAdminSession &&
    ["SELLER_BASIC", "SELLER_LIVE_PRO", "SELLER"].includes(normalizedRole);
  const isCarrierRole =
    Boolean(currentUser) &&
    !isAdminSession &&
    normalizedRole === "LOGISTICS_PROVIDER";
  const isBuyerOnly =
    Boolean(currentUser) &&
    !isAdminSession &&
    !isSellerRole &&
    !isCarrierRole;
  const isUserRegistered = Boolean(currentUser?.id || currentUser?.email);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showVehicleImportModal, setShowVehicleImportModal] = useState(false);
  const [vehicleImporterVerified, setVehicleImporterVerified] = useState(() => {
    try {
      const saved = localStorage.getItem("subastalatam_vehicle_importer_v1");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [pendingVehicleCheckoutItem, setPendingVehicleCheckoutItem] = useState(null);
  const activeActorEmail = currentUser?.email || subEmail || DEFAULT_ADMIN_EMAIL;

  function buildAuthHeaders() {
    const extra = { "Content-Type": "application/json" };
    if (currentUser?.id) extra["x-user-id"] = String(currentUser.id);
    if (currentUser?.email) extra["x-user-email"] = currentUser.email;
    return buildJwtHeaders(extra);
  }

  function addLog({ type, countryCode: logCountry = country.code, actor, detail }) {
    const entry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleString("es-419"),
      countryCode: logCountry,
      type,
      actor: actor || activeActorEmail,
      detail,
    };
    setLogs((prev) => [entry, ...prev]);
  }

  // Telemetría First-Party legal (sin PII, respetando opt-out ARCO del usuario)
  function trackBehaviorEvent(eventType, details = {}) {
    if (!API_URL) return;
    if (currentUser && currentUser.privacy_opt_in === false) return;
    const cookieConsent = getCookieConsent();
    if (cookieConsent && cookieConsent.analytics === false) return;
    try {
      fetch(`${API_URL}/api/affiliates/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType,
          userId: currentUser?.id || null,
          sessionKey: getOrCreateSessionKey(),
          countryCode: details.countryCode || country.code,
          categorySlug: details.categorySlug || "",
          listingId: details.listingId ? String(details.listingId) : "",
          referralCode: attribution?.referralCode || "",
          metadata: details.metadata || {},
        }),
      }).catch(() => {});
    } catch {
      // No bloquear nunca la experiencia del usuario
    }
  }

  // Captura automática de ?ref=CODIGO y parámetros UTM (persistencia 30 días + track-click)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refParam = normalizeReferralCodeClient(
      params.get("ref") || params.get("referral") || ""
    );
    const utmSource = String(params.get("utm_source") || "").trim().slice(0, 80);
    const utmMedium = String(params.get("utm_medium") || "").trim().slice(0, 80);
    const utmCampaign = String(params.get("utm_campaign") || "").trim().slice(0, 120);

    if (!refParam && !utmSource && !utmMedium && !utmCampaign) return;

    const existing = readSavedAttribution();
    const merged = saveAttribution({
      referralCode: refParam || existing?.referralCode || "",
      utmSource: utmSource || existing?.utmSource || "",
      utmMedium: utmMedium || existing?.utmMedium || "",
      utmCampaign: utmCampaign || existing?.utmCampaign || "",
    });
    setAttribution(merged);

    if (API_URL) {
      const dedupeKey = `sl_tracked_${merged.referralCode || "utm"}_${merged.utmSource}_${merged.utmCampaign}`;
      let alreadyTracked = false;
      try {
        alreadyTracked = Boolean(sessionStorage.getItem(dedupeKey));
      } catch {
        alreadyTracked = false;
      }

      if (!alreadyTracked) {
        try {
          sessionStorage.setItem(dedupeKey, "1");
        } catch {
          // ignore
        }
        fetch(`${API_URL}/api/affiliates/track-click`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            referralCode: merged.referralCode,
            utmSource: merged.utmSource,
            utmMedium: merged.utmMedium,
            utmCampaign: merged.utmCampaign,
            countryCode: countryCode,
            sessionKey: getOrCreateSessionKey(),
          }),
        }).catch(() => {});
      }
    }
  }, []);

  // Cargar configuración runtime de producción y catálogo real desde PostgreSQL
  async function loadCatalogListings(
    targetCountryCode = countryCode,
    allCountries = showAllCountriesCatalog
  ) {
    if (!API_URL) {
      setListings(INITIAL_LISTINGS);
      setListingsLoading(false);
      return;
    }

    setListingsLoading(true);
    setListingsError("");
    try {
      const qs = allCountries
        ? ""
        : `?country=${encodeURIComponent(
            String(targetCountryCode || "GT").toUpperCase()
          )}`;
      const res = await fetch(`${API_URL}/api/listings${qs}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo cargar el catálogo real.");
      }
      const rows = Array.isArray(data.listings) ? data.listings : [];
      const mapped = rows.map((row) =>
        mapDbListingToUi(row, COUNTRIES[targetCountryCode] || COUNTRIES.GT)
      );

      if (mapped.length === 0 && runtimeConfig.allowDemoFallback) {
        setListings(INITIAL_LISTINGS);
      } else {
        setListings(mapped);
        setSelectedItemId((prev) => {
          if (prev && mapped.some((m) => m.id === prev)) return prev;
          return mapped[0]?.id || "";
        });
      }
    } catch (err) {
      setListingsError(err.message);
      if (runtimeConfig.allowDemoFallback) {
        setListings(INITIAL_LISTINGS);
      }
    } finally {
      setListingsLoading(false);
    }
  }

  useEffect(() => {
    if (!API_URL) return;
    fetch(`${API_URL}/api/config/runtime`)
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (cfg && typeof cfg === "object") {
          setRuntimeConfig({
            productionCleanMode: Boolean(cfg.productionCleanMode),
            allowDemoFallback: Boolean(cfg.allowDemoFallback),
            paypalEnv: cfg.paypalEnv || "sandbox",
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadCatalogListings(countryCode, showAllCountriesCatalog);
  }, [countryCode, showAllCountriesCatalog, runtimeConfig.allowDemoFallback]);

  function applyAuthenticatedSession(user, isAdminFlag = false) {
    const normalized = normalizeUserObject(user);
    const derivedAdmin =
      Boolean(isAdminFlag) ||
      String(normalized?.role_type || "").toUpperCase() === "ADMIN" ||
      ADMIN_EMAILS.includes(String(normalized?.email || "").toLowerCase());

    setCurrentUser(normalized);
    setIsAdminSession(derivedAdmin);
    setAccessState(extractAccessFromUser(normalized));

    if (normalized?.email) {
      setSubEmail(normalized.email);
      setSubFullName(getUserDisplayName(normalized));
      localStorage.setItem("subastalatam_sub_email", normalized.email);
    }
  }

  function handleLogout(noticeText = "Sesión cerrada correctamente.") {
    clearAuthToken();
    setCurrentUser(null);
    setIsAdminSession(false);
    setAccessState(INITIAL_ACCESS_STATE);
    setPaymentMethods([]);
    setOffersList([]);
    setActiveOfferTimeline(null);
    setApplications([]);
    setTickets([]);
    setOrdersDualLeg([]);
    setTrackingByOrderId({});
    setAuthError("");
    setAuthMessage(noticeText);
    addLog({
      type: "LOGOUT",
      actor: activeActorEmail,
      detail: "Cierre de sesión seguro (JWT eliminado del navegador).",
    });
  }

  async function restoreSessionFromToken() {
    const token = getAuthToken();
    if (!API_URL || !token) return null;

    try {
      const res = await fetch(`${API_URL}/api/auth/me`, {
        headers: buildJwtHeaders(),
      });
      if (!res.ok) {
        if (res.status === 401) {
          clearAuthToken();
        }
        return null;
      }
      const data = await res.json();
      if (data.authenticated && data.user) {
        applyAuthenticatedSession(data.user, data.isAdmin);
        if (Array.isArray(data.paymentMethods)) {
          setPaymentMethods(data.paymentMethods);
        }
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleRecordLegalConsent(consentPayload) {
    const enriched = {
      ...consentPayload,
      email:
        currentUser?.email ||
        regEmail.trim().toLowerCase() ||
        subEmail.trim().toLowerCase() ||
        DEFAULT_ADMIN_EMAIL,
    };
    setLastLegalConsent(enriched);

    addLog({
      type: "CONSENTIMIENTO_LEGAL",
      countryCode: enriched.countryCode || country.code,
      actor: enriched.email,
      detail: `Cláusulas ${enriched.clauseVersion} aceptadas (${enriched.role} · ${enriched.operationType} · plan ${enriched.planId} · categoría ${enriched.categoryId}).`,
    });

    if (!API_URL) return enriched;

    try {
      const res = await fetch(`${API_URL}/api/legal/consents`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify(enriched),
      });
      if (res.ok) {
        const data = await res.json();
        const withHash = {
          ...enriched,
          consentHash: data.consentHash || null,
          consentId: data.consent?.id || null,
        };
        setLastLegalConsent(withHash);
        return withHash;
      }
    } catch {
      // Mantiene registro local en bitácora si el endpoint aún no responde
    }
    return enriched;
  }

  // Escucha expiración de JWT global desde authSession.js
  useEffect(() => {
    return onAuthExpired((ev) => {
      setCurrentUser(null);
      setIsAdminSession(false);
      setAccessState(INITIAL_ACCESS_STATE);
      setAuthMessage("");
      setAuthError(ev?.detail?.message || "Tu sesión expiró. Inicia sesión nuevamente.");
      setView("auth");
    });
  }, []);

  // Cola offline de pruebas de video (drenado automático al volver internet)
  useEffect(() => {
    let active = true;
    const headers = buildJwtHeaders(
      currentUser?.id || currentUser?.email
        ? {
            ...(currentUser?.id ? { "x-user-id": String(currentUser.id) } : {}),
            ...(currentUser?.email ? { "x-user-email": currentUser.email } : {}),
          }
        : {}
    );

    async function syncQueue() {
      const pending = await listPendingProofs().catch(() => []);
      if (!active) return;
      if (pending.length > 0 && navigator.onLine) {
        setProofStatusText(`Subiendo ${pending.length} prueba(s) pendiente(s)...`);
        const res = await flushProofQueue({ headers });
        if (!active) return;
        setProofStatusText(
          res.remaining > 0
            ? `Cola offline: ${res.remaining} pendiente(s)`
            : "Pruebas SHA-256 sincronizadas"
        );
      } else if (pending.length > 0) {
        setProofStatusText(`Offline: ${pending.length} prueba(s) en cola`);
      }
    }

    syncQueue();
    window.addEventListener("online", syncQueue);
    return () => {
      active = false;
      window.removeEventListener("online", syncQueue);
    };
  }, [currentUser?.id, currentUser?.email]);

  async function requestAiAssist(task, payload) {
    if (!API_URL) {
      return {
        source: "local-notice",
        note: "Configura VITE_API_URL para consultar /api/ai/assist en el backend.",
      };
    }
    setAiLoadingTask(task);
    try {
      const res = await fetch(`${API_URL}/api/ai/assist`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          task,
          payload: {
            countryCode: country.code,
            currencyCode: country.currency,
            ...payload,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || "No se pudo obtener asistencia de IA." };
      }
      return data.result || null;
    } catch (err) {
      return { error: `Error consultando IA: ${err.message}` };
    } finally {
      setAiLoadingTask("");
    }
  }

  async function handleAiListingDraft() {
    const res = await requestAiAssist("LISTING_DRAFT", {
      title: newTitle,
      category: newCategory,
      condition: newCondition,
      spec: newSpec,
      price: Number(newPriceLocal) || 0,
    });
    if (!res) return;
    setAiDraftResult(res);
    if (res.suggestedTitle && !newTitle.trim()) setNewTitle(res.suggestedTitle);
    if (res.suggestedSpec && !newSpec.trim()) setNewSpec(res.suggestedSpec);
    if (
      res.suggestedMinOffer &&
      Number.isFinite(Number(res.suggestedMinOffer)) &&
      !newMinOfferLocal
    ) {
      setNewMinOfferLocal(String(res.suggestedMinOffer));
    }
  }

  async function handleAiOfferCounter() {
    const offer = activeOfferTimeline?.offer;
    if (!offer) return;
    const res = await requestAiAssist("OFFER_COUNTER", {
      currentAmount: offer.offer_amount,
      basePrice: selectedItem?.basePriceUsd
        ? Number((selectedItem.basePriceUsd * country.rate).toFixed(2))
        : offer.offer_amount,
    });
    if (!res) return;
    setAiOfferResult(res);
    if (
      res.suggestedCounterAmount &&
      Number.isFinite(Number(res.suggestedCounterAmount)) &&
      !counterAmountInput
    ) {
      setCounterAmountInput(String(res.suggestedCounterAmount));
    }
  }

  async function handleAiFraudReview(app) {
    const res = await requestAiAssist("FRAUD_REVIEW", { application: app });
    if (!res) return;
    setAiFraudByApp((prev) => ({ ...prev, [app.id]: res }));
  }

  async function refreshUserAccess() {
    if (!API_URL || !getAuthToken()) return null;

    try {
      const res = await fetch(`${API_URL}/api/me/access`, {
        headers: buildJwtHeaders(),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.authenticated && data.user) {
        applyAuthenticatedSession(data.user, data.isAdmin);
        if (Array.isArray(data.paymentMethods)) {
          setPaymentMethods(data.paymentMethods);
        }
      }
      return data;
    } catch {
      return null;
    }
  }

  async function refreshSubscriptionAccess(targetEmail) {
    const cleanEmail = (targetEmail || currentUser?.email || subEmail || "")
      .trim()
      .toLowerCase();
    if (!API_URL || !cleanEmail) return null;

    try {
      const res = await fetch(
        `${API_URL}/api/me/can-auction?email=${encodeURIComponent(cleanEmail)}`,
        { headers: buildJwtHeaders() }
      );
      if (!res.ok) return null;
      const data = await res.json();
      setSubscriptionAccess({
        canCreateAuction: Boolean(data.canCreateAuction),
        status: data.status || "NONE",
        planCode: data.planCode || null,
        allowsLive: Boolean(data.allowsLive),
      });
      return data;
    } catch {
      return null;
    }
  }

  async function loadBillingSettings() {
    if (!API_URL) return;
    try {
      const endpoint = getAuthToken()
        ? `${API_URL}/api/admin/billing/settings`
        : `${API_URL}/api/billing/settings`;
      const res = await fetch(endpoint, { headers: buildJwtHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.settings) {
        setBillingSettings({
          local_commission_pct: Number(data.settings.local_commission_pct ?? 5),
          us_commission_pct: Number(data.settings.us_commission_pct ?? 5),
          us_invoice_fee_pct: Number(data.settings.us_invoice_fee_pct ?? 3),
          us_local_tax_pct: Number(data.settings.us_local_tax_pct ?? 12),
          tax_name: data.settings.tax_name || "IVA",
          updated_by: data.settings.updated_by || null,
          updated_at: data.settings.updated_at || null,
        });
      }
    } catch {
      // Ignorar si el endpoint aun no responde
    }
  }

  async function handleSaveBillingSettings(e) {
    e.preventDefault();
    if (!API_URL) {
      setBillingFeedback("Configura VITE_API_URL para guardar en el backend.");
      return;
    }
    setBillingSaving(true);
    setBillingFeedback("");
    try {
      const res = await fetch(`${API_URL}/api/admin/billing/settings`, {
        method: "PUT",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          local_commission_pct: Number(billingSettings.local_commission_pct),
          us_commission_pct: Number(billingSettings.us_commission_pct),
          us_invoice_fee_pct: Number(billingSettings.us_invoice_fee_pct),
          us_local_tax_pct: Number(billingSettings.us_local_tax_pct),
          tax_name: String(billingSettings.tax_name || "IVA").trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBillingFeedback(data.error || "No se pudo actualizar la configuración.");
        return;
      }
      if (data.settings) setBillingSettings(data.settings);
      setBillingFeedback("Configuración de comisiones e impuestos guardada correctamente.");
      addLog({
        type: "ADMIN_BILLING_SETTINGS",
        actor: activeActorEmail,
        detail: `Comisión local=${billingSettings.local_commission_pct}%, US=${billingSettings.us_commission_pct}%, facturación US=${billingSettings.us_invoice_fee_pct}%, ${billingSettings.tax_name}=${billingSettings.us_local_tax_pct}%`,
      });
    } catch (err) {
      setBillingFeedback(`Error guardando configuración: ${err.message}`);
    } finally {
      setBillingSaving(false);
    }
  }

  async function handlePreviewBilling() {
    if (!API_URL) return;
    try {
      const res = await fetch(`${API_URL}/api/billing/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemAmount: Number(billingPreviewInput.itemAmount) || 0,
          shippingAmount: Number(billingPreviewInput.shippingAmount) || 0,
          originCountryCode: billingPreviewInput.originCountryCode,
          shippingMode: billingPreviewInput.shippingMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.breakdown) {
        setBillingPreviewResult(data.breakdown);
      }
    } catch {
      // ignore
    }
  }

  async function loadAdminApplications() {
    if (!API_URL || !getAuthToken()) return;

    try {
      const res = await fetch(`${API_URL}/api/admin/onboarding`, {
        headers: buildJwtHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      setApplications(data.applications || []);
    } catch {
      // Ignorar si no hay sesión admin
    }
  }

  async function loadMyOffers() {
    if (!API_URL || !getAuthToken()) return;

    try {
      const res = await fetch(`${API_URL}/api/offers`, {
        headers: buildJwtHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      setOffersList(data.offers || []);
    } catch {
      // Sin sesión activa
    }
  }

  // Captura automática de orden PayPal v2 cuando el usuario regresa de aprobar el pago en PayPal
  async function captureReturnedPayPalOrder(paypalOrderId) {
    if (!API_URL || !paypalOrderId) return;
    setIsProcessingPayPal(true);
    setCheckoutError("");
    setPaymentSuccess(false);
    setView("checkout");

    try {
      const res = await fetch(`${API_URL}/api/orders/paypal/capture`, {
        method: "POST",
        headers: buildJwtHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ paypalOrderId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data.error || "PayPal no confirmó la captura del pago. Intenta nuevamente."
        );
      }

      sessionStorage.removeItem(PENDING_PAYPAL_ORDER_KEY);
      setPaymentSuccess(true);
      setPaypalReceipt({
        paypalOrderId,
        captureId: data.captureId || data.order?.paypal_capture_id || "CONFIRMADO",
        trackingNumber: data.dispatchLabel?.tracking_number || null,
        carrierName:
          data.dispatchLabel?.carrier_name || data.order?.carrier_name || "Courier",
        eta:
          data.dispatchLabel?.committed_eta_text ||
          data.order?.committed_eta_text ||
          "24 a 72 horas",
        totalAmount: data.order?.total_amount,
        currencyCode: data.order?.currency_code || country.currency,
        escrowStatus: data.order?.escrow_status || "ESCROW_HELD",
      });

      trackBehaviorEvent("PURCHASE_OK", {
        listingId: data.order?.listing_id || selectedItem?.dbId || "",
        categorySlug: selectedItem?.category || "",
        metadata: {
          paypalOrderId,
          totalAmount: data.order?.total_amount || null,
        },
      });
      trackMarketingEvent("Purchase", {
        eventId: `pp_${paypalOrderId}`,
        value: Number(data.order?.total_amount || 0),
        currency: data.order?.currency_code || country.currency,
        contentId: data.order?.listing_id || selectedItem?.dbId || "",
        contentName: selectedItem?.title || "Compra SubastaLatam",
        contentCategory: selectedItem?.category || "marketplace",
      });

      addLog({
        type: "PAGO_PAYPAL_CAPTURADO",
        actor: activeActorEmail,
        detail: `Pago PayPal capturado (${data.captureId || paypalOrderId}). Guía: ${
          data.dispatchLabel?.tracking_number || "en proceso"
        }.`,
      });

      // Refrescar catálogo real para reflejar el producto vendido
      loadCatalogListings(countryCode, showAllCountriesCatalog);
    } catch (err) {
      setCheckoutError(err.message);
    } finally {
      setIsProcessingPayPal(false);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const subParam = params.get("subscription");
    const paypalReturn = params.get("paypal_order_return");
    const paypalCancel = params.get("paypal_order_cancel");
    const paypalToken =
      params.get("token") || sessionStorage.getItem(PENDING_PAYPAL_ORDER_KEY) || "";
    const savedEmail = localStorage.getItem("subastalatam_sub_email") || "";
    if (savedEmail && !subEmail) {
      setSubEmail(savedEmail);
    }

    restoreSessionFromToken().then((sessionData) => {
      const resolvedEmail = sessionData?.user?.email || savedEmail;

      // Retorno desde Pasarela Local Visa/Mastercard (Recurrente)
      const cardOrderReturn = params.get("card_order_return");
      const cardOrderCancel = params.get("card_order_cancel");
      const cardOrderId = params.get("orderId");
      const walletCardReturn = params.get("wallet_card_return");
      if (walletCardReturn === "1") {
        setView("wallet");
        window.history.replaceState({}, "", window.location.pathname);
      } else if (cardOrderCancel === "1") {
        setCheckoutError("El pago con tarjeta local (Recurrente) fue cancelado.");
        setView("checkout");
        window.history.replaceState({}, "", window.location.pathname);
        return;
      } else if (cardOrderReturn === "1" && cardOrderId && sessionData?.authenticated) {
        fetch(`${API_URL}/api/orders/card/recurrente/status/${encodeURIComponent(cardOrderId)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.order) {
              setPaypalReceipt({
                paypalOrderId: data.order.external_payment_ref || `ORD-${data.order.id}`,
                captureId: data.order.payment_method_label || "VISA_MASTERCARD_LOCAL",
                escrowStatus: data.order.escrow_status || "HELD_UNTIL_DELIVERED",
                trackingNumber: data.order.tracking_number || "",
                carrierName: data.order.dl_carrier_name || data.order.carrier_name || "",
                eta: data.order.dl_eta || data.order.committed_eta_text || "24 a 72 horas",
                totalAmount: data.order.total_amount,
                currencyCode: data.order.currency_code,
              });
              trackMarketingEvent("Purchase", {
                contentId: data.order.listing_id || data.order.id,
                contentName: `Orden Tarjeta Local #${data.order.id}`,
                contentCategory: "local_card_purchase",
                value: Number(data.order.total_amount || 0),
                currency: data.order.currency_code || "GTQ",
              });
              setView("checkout");
            }
          })
          .catch(() => {})
          .finally(() => {
            window.history.replaceState({}, "", window.location.pathname);
          });
        return;
      }

            // Retorno desde PayPal Orders v2 (compra real)
      if (paypalReturn === "1" && paypalToken) {
        if (sessionData?.authenticated) {
          captureReturnedPayPalOrder(paypalToken);
        } else {
          setCheckoutError(
            "Inicia sesión nuevamente para finalizar la captura de tu pago en PayPal."
          );
          setView("auth");
        }
        return;
      }

      if (paypalCancel === "1") {
        sessionStorage.removeItem(PENDING_PAYPAL_ORDER_KEY);
        setCheckoutError("El pago en PayPal fue cancelado antes de completarse.");
        setView("checkout");
        window.history.replaceState({}, "", window.location.pathname);
        return;
      }

      // Retorno desde vinculación automática de PayPal (Vault Setup Token)
      const vaultReturn = params.get("paypal_vault_return");
      const vaultCancel = params.get("paypal_vault_cancel");
      const approvalTokenId =
        params.get("approval_token_id") ||
        sessionStorage.getItem("subastalatam_paypal_setup_token") ||
        "";

      if (vaultCancel === "1") {
        sessionStorage.removeItem("subastalatam_paypal_setup_token");
        setAuthError("Cancelaste la autorización de PayPal.");
        setView("auth");
        window.history.replaceState({}, "", window.location.pathname);
        return;
      }

      if (vaultReturn === "1" && approvalTokenId) {
        if (sessionData?.authenticated) {
          setIsConnectingPayPal(true);
          setView("auth");
          fetch(`${API_URL}/api/payment-methods/paypal/confirm`, {
            method: "POST",
            headers: buildJwtHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ setupTokenId: approvalTokenId }),
          })
            .then(async (r) => {
              const d = await r.json().catch(() => ({}));
              if (!r.ok) throw new Error(d.error || "No se pudo confirmar PayPal.");
              sessionStorage.removeItem("subastalatam_paypal_setup_token");
              if (d.paymentMethod) {
                setPaymentMethods((prev) => [
                  d.paymentMethod,
                  ...prev.filter((m) => m.id !== d.paymentMethod.id),
                ]);
              }
              setAuthMessage(
                `¡PayPal vinculado automáticamente! Ya tienes el pago listo para pujar en Subastas Live.`
              );
            })
            .catch((err) => setAuthError(err.message))
            .finally(() => {
              setIsConnectingPayPal(false);
              window.history.replaceState({}, "", window.location.pathname);
            });
        } else {
          setAuthError("Inicia sesión nuevamente para terminar de vincular tu PayPal.");
          setView("auth");
        }
        return;
      }

      // Retorno desde suscripción de vendedor PayPal
      if (subParam === "success") {
        setSubStatusMessage(
          "Regresaste de PayPal. Verificando estado de tu suscripción de subastador..."
        );
        setView("subscriptions");
        if (resolvedEmail) {
          refreshSubscriptionAccess(resolvedEmail).then((data) => {
            if (data?.canCreateAuction) {
              trackMarketingEvent("Subscribe", {
                contentId: data.planCode || "SELLER_PLAN",
                contentName: `Suscripción ${data.planCode || "Vendedor"}`,
                contentCategory: "seller_subscription",
                currency: "USD",
                value:
                  data.planCode === SUBSCRIPTION_PLANS.SELLER_LIVE_PRO.id
                    ? SUBSCRIPTION_PLANS.SELLER_LIVE_PRO.monthlyFeeUsd
                    : SUBSCRIPTION_PLANS.SELLER_BASIC.monthlyFeeUsd,
              });
              setSubStatusMessage(
                `Suscripción activa (${data.planCode}). Recuerda que el administrador debe validar tu expediente para operar.`
              );
            } else {
              setSubStatusMessage(
                "Pago aprobado en PayPal. Si aún figura pendiente, espera unos segundos mientras el webhook activa tu plan."
              );
            }
          });
        }
      } else if (subParam === "cancel") {
        setSubStatusMessage("La suscripción en PayPal fue cancelada.");
        setView("subscriptions");
      } else if (resolvedEmail) {
        refreshSubscriptionAccess(resolvedEmail);
      }
    });
  }, []);

  useEffect(() => {
    if (currentUser?.email) {
      refreshSubscriptionAccess(currentUser.email);
      loadMyOffers();
    }
  }, [currentUser?.email]);

  // Cargar tickets persistentes de soporte desde /api/support/tickets
  useEffect(() => {
    if (!API_URL || !getAuthToken() || !currentUser?.id) return;
    fetch(`${API_URL}/api/support/tickets`, {
      headers: buildJwtHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.tickets)) {
          setTickets(data.tickets);
        }
      })
      .catch(() => {});
  }, [currentUser?.id]);

  // Cargar etiquetas / órdenes con soporte dual-leg desde /api/dispatch-labels
  useEffect(() => {
    if (!API_URL || !getAuthToken() || !currentUser?.id) return;
    fetch(`${API_URL}/api/dispatch-labels`, {
      headers: buildJwtHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.labels)) {
          setOrdersDualLeg(data.labels);
        }
      })
      .catch(() => {});
  }, [currentUser?.id]);

  async function handleRefreshOrderTracking(order) {
    const trackNum =
      order?.forwarder_tracking_number ||
      order?.us_tracking_number ||
      order?.tracking_number;
    if (!API_URL || !trackNum) return;
    const res = await fetch(
      `${API_URL}/api/tracking/${encodeURIComponent(trackNum)}`
    );
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (data) {
      setTrackingByOrderId((prev) => ({ ...prev, [order.id]: data }));
    }
  }

  async function handleAssignOrderTracking(
    order,
    { usTrackingNumber, forwarderTrackingNumber }
  ) {
    if (!API_URL || !order?.id) return;
    const primaryTrack = forwarderTrackingNumber || usTrackingNumber;
    if (!primaryTrack) return;
    const res = await fetch(
      `${API_URL}/api/dispatch-labels/${order.id}/tracking`,
      {
        method: "PATCH",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          trackingNumber: primaryTrack,
          carrierName: order.carrier_name || "Dual-Leg US/Miami",
          usTrackingNumber,
          forwarderTrackingNumber,
        }),
      }
    );
    if (res.ok) {
      addLog({
        type: "TRACKING_ASIGNADO",
        actor: activeActorEmail,
        detail: `Guías guardadas para orden #${order.id} (US: ${usTrackingNumber || "N/A"} / Fwd: ${forwarderTrackingNumber || "N/A"}).`,
      });
      await handleRefreshOrderTracking({
        ...order,
        us_tracking_number: usTrackingNumber || order.us_tracking_number,
        forwarder_tracking_number:
          forwarderTrackingNumber || order.forwarder_tracking_number,
      });
    }
  }

  useEffect(() => {
    if (!isAdminSession) {
      setOrderRoleView(isSellerRole ? "SELLER" : "BUYER");
    }
  }, [isAdminSession, isSellerRole]);

  useEffect(() => {
    if (view === "admin" && isAdminSession) {
      loadAdminApplications();
      loadBillingSettings();
    } else if (view === "offers" && currentUser?.id) {
      loadMyOffers();
    } else if (view === "live") {
      trackBehaviorEvent("JOIN_LIVE", {
        categorySlug: selectedItem?.category || "live",
        listingId: selectedItem?.dbId || selectedItem?.id || "",
      });
    }
  }, [view, isAdminSession, currentUser?.id]);

  async function handleStartSellerSubscription(planCode) {
    setSubStatusMessage("");
    const emailToUse = (subEmail || currentUser?.email || "").trim().toLowerCase();
    const nameToUse = (subFullName || getUserDisplayName(currentUser) || "").trim();

    if (selectedSubPlanCode !== planCode) {
      setSelectedSubPlanCode(planCode);
      setAcceptedSubLegal(false);
      setSubStatusMessage(
        "Plan seleccionado en las cláusulas legales. Revisa y acepta los términos del plan antes de continuar a PayPal."
      );
      return;
    }

    if (!acceptedSubLegal) {
      setSubStatusMessage(
        "Debes aceptar las cláusulas legales, comisiones e impuestos del plan antes de suscribirte con PayPal."
      );
      return;
    }

    if (!emailToUse || !emailToUse.includes("@") || !nameToUse) {
      setSubStatusMessage(
        "Ingresa tu nombre completo y correo electrónico antes de suscribirte con PayPal."
      );
      return;
    }

    if (!API_URL) {
      setSubStatusMessage(
        "Falta configurar VITE_API_URL en Render apuntando a tu backend para crear suscripciones reales en PayPal."
      );
      return;
    }

    setIsSubscribing(true);
    try {
      localStorage.setItem("subastalatam_sub_email", emailToUse);
      const res = await fetch(`${API_URL}/api/subscriptions/create`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          email: emailToUse,
          fullName: nameToUse,
          countryCode: country.code,
          planCode,
          legalConsent: lastLegalConsent,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.approveUrl) {
        setSubStatusMessage(
          data.error || "No se pudo generar el enlace de suscripción en PayPal."
        );
        return;
      }

      trackMarketingEvent("InitiateCheckout", {
        eventId: `sub_${data.subscriptionId || Date.now()}`,
        value: selectedSubPlan.priceUsd,
        currency: "USD",
        contentId: planCode,
        contentName: selectedSubPlan.name,
        contentCategory: "seller_subscription",
      });

      addLog({
        type: "SUSCRIPCION_PAYPAL_INICIADA",
        actor: emailToUse,
        detail: `Plan ${planCode} iniciado (${data.subscriptionId}) en ${country.name}.`,
      });

      window.location.href = data.approveUrl;
    } catch (err) {
      setSubStatusMessage(`Error al conectar con el servidor: ${err.message}`);
    } finally {
      setIsSubscribing(false);
    }
  }

  const liveLobbyItems = useMemo(() => {
    const base = listings.filter(
      (item) =>
        Boolean(item.isLiveAuction) ||
        String(item.status || "").toUpperCase() === "LIVE" ||
        String(item.mode || "").toLowerCase().includes("live")
    );
    const poolItems = base.length > 0 ? base : listings.slice(0, 6);
    if (liveLobbyCategory === "Todos") return poolItems;
    return poolItems.filter((item) => item.category === liveLobbyCategory);
  }, [listings, liveLobbyCategory]);

  const selectedItem = useMemo(() => {
    if (!Array.isArray(listings) || listings.length === 0) return null;
    return listings.find((item) => item.id === selectedItemId) || listings[0];
  }, [listings, selectedItemId]);

  const countryCarriers = useMemo(
    () => carriers.filter((c) => c.countryCode === country.code),
    [carriers, country.code]
  );

  const activeCarrier = useMemo(
    () =>
      countryCarriers.find((c) => c.id === selectedCarrierId) ||
      countryCarriers[0] || {
        id: "default-car",
        companyName: `Courier Estándar ${country.name}`,
        baseRateUsd: 10,
        eta: "24 a 72 horas",
      },
    [countryCarriers, selectedCarrierId, country.name]
  );

  const filteredListings = useMemo(() => {
    const maxUsd =
      maxPriceLocalFilter && Number(maxPriceLocalFilter) > 0
        ? Number(maxPriceLocalFilter) / country.rate
        : null;

    return listings.filter((item) => {
      const matchCat =
        selectedCategory === "Todos" || item.category === selectedCategory;
      const matchFormat =
        selectedFormatFilter === "ALL" ||
        (item.listingFormat || item.mode) === selectedFormatFilter ||
        item.mode === selectedFormatFilter;
      const matchCondition =
        selectedConditionFilter === "ALL" ||
        (item.condition || "")
          .toLowerCase()
          .includes(selectedConditionFilter.toLowerCase());
      const matchPrice = maxUsd === null || item.basePriceUsd <= maxUsd;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        (item.brand || "").toLowerCase().includes(q) ||
        (item.category || "").toLowerCase().includes(q);
      return matchCat && matchFormat && matchCondition && matchPrice && matchSearch;
    });
  }, [
    listings,
    selectedCategory,
    selectedFormatFilter,
    selectedConditionFilter,
    maxPriceLocalFilter,
    country.rate,
    searchQuery,
  ]);

  const currentBidUsd = selectedItem
    ? activeBidByItem[selectedItem.id] || selectedItem.basePriceUsd || 0
    : 0;

  function toggleWatchlist(id) {
    const exists = watchlist.includes(id);
    setWatchlist((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    if (!exists) {
      const target = listings.find((x) => x.id === id);
      if (target) {
        trackMarketingEvent("AddToWishlist", {
          contentId: target.dbId || target.id,
          contentName: target.title,
          contentCategory: target.category,
          value: Number((target.basePriceUsd * country.rate).toFixed(2)),
          currency: country.currency,
        });
      }
    }
  }

  function handleLiveBidUsd(item, nextUsd, localLabel = null) {
    if (!item) return;
    const isApproved =
      isAdminSession ||
      (accessState.can_enter_platform &&
        accessState.can_buy &&
        accessState.account_status === "APPROVED" &&
        !accessState.security_hold);
    if (!isApproved || !hasPaymentMethod) {
      setAuthMessage("");
      setAuthError(
        !isApproved
          ? "Tu registro oficial debe estar aprobado para pujar en Subastas Live."
          : "Debes vincular una tarjeta tokenizada o método de pago activo para pujar en Subastas Live."
      );
      setView("auth");
      return;
    }
    setActiveBidByItem((prev) => ({ ...prev, [item.id]: nextUsd }));
    trackBehaviorEvent("BID_PLACED", {
      categorySlug: item.category || "",
      listingId: item.dbId || item.id,
      metadata: { bidUsd: Number(nextUsd.toFixed(2)) },
    });
    trackMarketingEvent("LiveBid", {
      contentId: item.dbId || item.id,
      contentName: item.title,
      contentCategory: item.category,
      value: Number((nextUsd * country.rate).toFixed(2)),
      currency: country.currency,
    });
    addLog({
      type: "PUJA_LIVE",
      actor: currentUser?.email || `comprador_${country.code.toLowerCase()}`,
      detail: `Puja en Live de ${
        localLabel
          ? `${country.symbol} ${localLabel} ${country.currency}`
          : formatCountryMoney(nextUsd, country)
      } en "${item.title}".`,
    });
  }

  async function handleSettleLiveWinnerFromStage(itemOrPayload, bidUsdArg, proofMetaArg = null) {
    const isPayloadObj =
      itemOrPayload &&
      typeof itemOrPayload === "object" &&
      "item" in itemOrPayload &&
      "winningBidUsd" in itemOrPayload;
    const item = isPayloadObj ? itemOrPayload.item : itemOrPayload;
    const bidUsd = isPayloadObj
      ? Number(itemOrPayload.winningBidUsd || 0)
      : Number(bidUsdArg || 0);
    const proofMeta = isPayloadObj
      ? {
          sha256: itemOrPayload.proofHash || "",
          proofHash: itemOrPayload.proofHash || "",
        }
      : proofMetaArg;

    if (!item) return false;
    const winnerIdNum = Number(currentUser?.id) || 0;
    const winnerLabel =
      (isPayloadObj && itemOrPayload.winnerLabel) ||
      getUserDisplayName(currentUser) ||
      (winnerIdNum ? `Usuario #${winnerIdNum}` : "Ganador");
    const settledAt = new Date().toLocaleString("es-419", {
      dateStyle: "short",
      timeStyle: "short",
    });

    if (item?.id) {
      setSelectedItemId(item.id);
      setActiveBidByItem((prev) => ({ ...prev, [item.id]: bidUsd }));
    }

    if (!API_URL) {
      setWonModalData({
        winnerLabel,
        captureId: "",
        chargeStatus: "PROCESSING",
        proofHash: proofMeta?.sha256 || proofMeta?.proofHash || "",
        settledAt,
      });
      return true;
    }

    try {
      const res = await fetch(`${API_URL}/api/live/settle-winner`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          listingId: item.dbId || item.id,
          winnerUserId: winnerIdNum || 1,
          winningAmount: Number((bidUsd * country.rate).toFixed(2)),
          currencyCode: country.currency,
        }),
      });
      const data = await res.json();

      if (res.status === 402) {
        setWonModalData({
          winnerLabel,
          captureId: "",
          chargeStatus: "FAILED",
          fallbackMode: "PAYPAL_ORDERS_V2",
          winningBidUsd: bidUsd,
          proofHash: proofMeta?.sha256 || proofMeta?.proofHash || "",
          settledAt,
        });
        addLog({
          type: "COBRO_LIVE_FALLIDO",
          actor: currentUser?.email || winnerLabel,
          detail: `Cobro automático rechazado en "${item.title}": sin método guardado activo. Se ofrece pago con PayPal.`,
        });
        return false;
      }

      if (!res.ok) return false;

      const captureId = data.charge?.provider_capture_id || "OK";
      setWonModalData({
        winnerLabel,
        captureId,
        chargeStatus: data.charge?.status || "PAID",
        proofHash: proofMeta?.sha256 || proofMeta?.proofHash || "",
        settledAt,
      });
      trackMarketingEvent("Purchase", {
        eventId: `live_${captureId}`,
        value: Number((bidUsd * country.rate).toFixed(2)),
        currency: country.currency,
        contentId: item.dbId || item.id,
        contentName: item.title,
        contentCategory: item.category || "live_auction",
      });
      addLog({
        type: "COBRO_LIVE_APROBADO",
        actor: currentUser?.email || winnerLabel,
        detail: `Lote "${item.title}" adjudicado y cobrado (${captureId}) por ${formatCountryMoney(
          bidUsd,
          country
        )}.`,
      });
      return true;
    } catch {
      return false;
    }
  }

  function handleSendLiveChatText(payload) {
    const isObj = payload && typeof payload === "object";
    const text = String(isObj ? payload.text : payload || "").trim();
    if (!text) return;

    const nowTime = new Date().toLocaleTimeString("es-419", {
      hour: "2-digit",
      minute: "2-digit",
    });

    const entry = {
      id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      user:
        (isObj && payload.user) ||
        getUserDisplayName(currentUser) ||
        `usuario_${country.code.toLowerCase()}`,
      role: (isObj && payload.role) || (accessState.can_sell ? "HOST" : "BUYER"),
      isQuestion: Boolean(isObj ? payload.isQuestion : text.includes("?")),
      text,
      time: (isObj && payload.time) || nowTime,
    };

    setLiveChatMessages((prev) => [...prev.slice(-79), entry]);
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    setAuthError("");
    setAuthMessage("");

    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !loginPassword) {
      setAuthError("Ingresa tu correo electrónico y contraseña.");
      return;
    }

    if (!API_URL) {
      setAuthError(
        "Configura VITE_API_URL apuntando a tu backend en Render para iniciar sesión real con JWT."
      );
      return;
    }

    setIsLoggingIn(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setAuthError(data.error || "No se pudo iniciar sesión.");
        return;
      }

      setAuthToken(data.token);
      applyAuthenticatedSession(data.user, data.isAdmin);
      setLoginPassword("");
      setShowForgotPassword(false);
      setAuthMessage(
        `Sesión verificada con JWT para ${getUserDisplayName(data.user)} (${data.user.email}).`
      );
      addLog({
        type: "LOGIN_JWT",
        actor: data.user.email,
        detail: `Inicio de sesión seguro en ${country.name}.`,
      });
      await loadMyOffers();
      if (data.isAdmin) {
        await loadAdminApplications();
      }
    } catch (err) {
      setAuthError(`Error conectando con el servidor: ${err.message}`);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    setAuthError("");
    setAuthMessage("");

    if (!regName.trim() || !regEmail.trim() || !regTaxId.trim()) {
      setAuthError(
        "Completa nombre/negocio, correo electrónico y documento/NIT/DPI/RUC para validar tu país."
      );
      return;
    }
    if (regPassword.length < 8) {
      setAuthError("La contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (regPassword !== regPasswordConfirm) {
      setAuthError("Las contraseñas no coinciden.");
      return;
    }
    if (!acceptedRegLegal) {
      setAuthError(
        "Debes aceptar las cláusulas legales y condiciones antifraude de tu país antes de enviar tu registro."
      );
      return;
    }

    const cleanEmail = regEmail.trim().toLowerCase();

    if (!API_URL) {
      const registered = normalizeUserObject({
        name: regName.trim(),
        email: cleanEmail,
        role: regRoleType,
        countryCode: country.code,
        paypalAccount: regPaypal.trim() || country.paypalAccount,
        address: regAddress.trim() || country.shippingAddress,
        account_status: "PENDING_ADMIN_REVIEW",
      });
      applyAuthenticatedSession(registered, false);
      setAuthMessage(
        `Vista previa local: solicitud registrada para ${registered.name}. Configura VITE_API_URL para persistencia real con JWT.`
      );
      setRegPassword("");
      setRegPasswordConfirm("");
      return;
    }

    setIsRegistering(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          password: regPassword,
          fullNameOrBusiness: regName.trim(),
          roleType: regRoleType,
          countryCode: country.code,
          taxOrNationalId: regTaxId.trim(),
          phoneNumber: regPhone.trim(),
          addressLine: regAddress.trim() || country.shippingAddress,
          legalConsent: lastLegalConsent,
          referralCode: attribution?.referralCode || "",
          utmSource: attribution?.utmSource || "",
          utmMedium: attribution?.utmMedium || "",
          utmCampaign: attribution?.utmCampaign || "",
          privacyOptIn: regPrivacyOptIn,
          marketingOptIn: regMarketingOptIn,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "No se pudo registrar la cuenta en el servidor.");
        return;
      }

      if (data.token) {
        setAuthToken(data.token);
      }
      if (data.user) {
        applyAuthenticatedSession(
          {
            ...data.user,
            paypalAccount: regPaypal.trim() || country.paypalAccount,
            address: regAddress.trim() || country.shippingAddress,
          },
          data.isAdmin
        );
      }

      setAuthMessage(
        `${data.message} Riesgo antifraude inicial: ${
          data.application?.fraud_risk_score ?? 0
        }.${
          attribution?.referralCode
            ? ` Referido por código: ${attribution.referralCode}.`
            : ""
        }`
      );
      trackMarketingEvent("CompleteRegistration", {
        contentName: regRoleType,
        contentCategory: country.code,
        currency: country.currency,
      });
      addLog({
        type: "REGISTRO_USUARIO",
        actor: cleanEmail,
        detail: `Cuenta segura creada (${regRoleType}) en ${country.name}${
          attribution?.referralCode ? ` · ref=${attribution.referralCode}` : ""
        }.`,
      });

      setRegPassword("");
      setRegPasswordConfirm("");
      setRegTaxId("");
      setRegPhone("");
      setAcceptedRegLegal(false);
      await refreshSubscriptionAccess(cleanEmail);
    } catch (err) {
      setAuthError(`Error conectando con el backend: ${err.message}`);
    } finally {
      setIsRegistering(false);
    }
  }

  async function handleChangePasswordSubmit(e) {
    e.preventDefault();
    setAuthError("");
    setAuthMessage("");

    if (!API_URL || !getAuthToken()) {
      setAuthError(
        "Debes iniciar sesión con tu cuenta en el backend para cambiar tu contraseña."
      );
      return;
    }
    if (newPasswordInput.length < 8) {
      setAuthError("La nueva contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (newPasswordInput !== confirmNewPasswordInput) {
      setAuthError("La confirmación de la nueva contraseña no coincide.");
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/change-password`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          currentPassword: currentPasswordInput,
          newPassword: newPasswordInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "No se pudo actualizar la contraseña.");
        return;
      }
      setCurrentPasswordInput("");
      setNewPasswordInput("");
      setConfirmNewPasswordInput("");
      setAuthMessage(data.message || "Contraseña actualizada correctamente.");
    } catch (err) {
      setAuthError(`Error actualizando contraseña: ${err.message}`);
    } finally {
      setIsChangingPassword(false);
    }
  }

  async function handleConnectPayPalAutomatic() {
    setAuthError("");
    setAuthMessage("");
    if (!API_URL) {
      setAuthError("Configura VITE_API_URL para conectar con PayPal.");
      return;
    }
    if (!currentUser?.id) {
      setAuthError("Inicia sesión primero para vincular tu cuenta de PayPal.");
      return;
    }
    setIsConnectingPayPal(true);
    try {
      const res = await fetch(`${API_URL}/api/payment-methods/paypal/setup`, {
        method: "POST",
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.approveUrl) {
        if (res.status === 403 || res.status === 502 || data?.code === "PAYPAL_VAULT_NOT_ENABLED") {
          setShowCardVaultForm(true);
        }
        throw new Error(
          data.error || "No se pudo iniciar la autorización con PayPal."
        );
      }
      if (data.setupTokenId) {
        sessionStorage.setItem(
          "subastalatam_paypal_setup_token",
          data.setupTokenId
        );
      }
      window.location.href = data.approveUrl;
    } catch (err) {
      setAuthError(err.message);
      setIsConnectingPayPal(false);
    }
  }

  async function handleSaveTokenizedCard(e) {
    e.preventDefault();
    setAuthError("");
    setAuthMessage("");

    if (!API_URL) {
      setAuthError("Configura VITE_API_URL para vincular tu tarjeta tokenizada.");
      return;
    }
    if (!currentUser?.id) {
      setAuthError("Inicia sesión primero para vincular tu tarjeta.");
      return;
    }

    const cleanLast4 = String(cardLast4Input || "").replace(/\D/g, "").slice(-4);
    if (cleanLast4.length !== 4) {
      setAuthError("Ingresa los últimos 4 dígitos de la tarjeta.");
      return;
    }
    if (String(cardVaultTokenInput || "").trim().length < 6) {
      setAuthError(
        "Ingresa el token de bóveda / pasarela (nunca el número completo de tarjeta ni CVV)."
      );
      return;
    }

    setIsSavingCardVault(true);
    try {
      const res = await fetch(`${API_URL}/api/payment-methods/card/tokenize`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          provider: "CARD",
          gateway: cardGatewayInput,
          cardBrand: cardBrandInput,
          last4: cleanLast4,
          expMonth: cardExpMonthInput.trim(),
          expYear: cardExpYearInput.trim(),
          tokenReference: cardVaultTokenInput.trim(),
          billingCountryCode: country.code,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo guardar la tarjeta tokenizada.");
      }

      if (data.paymentMethod) {
        setPaymentMethods((prev) => [
          data.paymentMethod,
          ...prev.filter((m) => m.id !== data.paymentMethod.id),
        ]);
      }
      setCardLast4Input("");
      setCardExpMonthInput("");
      setCardExpYearInput("");
      setCardVaultTokenInput("");
      setShowCardVaultForm(false);
      setAuthMessage(
        `Tarjeta tokenizada vinculada (${data.paymentMethod?.label || "CARD"}). ¡Pago listo para Live!`
      );
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsSavingCardVault(false);
    }
  }

  async function handleSavePaymentMethod(e) {
    e.preventDefault();
    setAuthError("");
    setAuthMessage("");
    if (!API_URL) {
      setAuthError("Configura VITE_API_URL para guardar métodos de pago en el backend.");
      return;
    }
    try {
      const res = await fetch(`${API_URL}/api/payment-methods`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          provider: paymentProviderInput,
          providerReference: paymentRefInput.trim(),
          billingCountryCode: country.code,
          label: `${paymentProviderInput} autorizado (${country.code})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "No se pudo guardar el método de pago.");
        return;
      }
      setPaymentRefInput("");
      if (data.paymentMethod) {
        setPaymentMethods((prev) => [data.paymentMethod, ...prev.filter((m) => m.id !== data.paymentMethod.id)]);
      }
      setAuthMessage(
        `Método ${data.paymentMethod?.provider} guardado para cobros automáticos en subastas/Live.`
      );
    } catch (err) {
      setAuthError(`Error guardando método de pago: ${err.message}`);
    }
  }

  async function handleAdminDecision(appId, decision) {
    setAdminFeedback("");
    if (!API_URL) return;
    try {
      const res = await fetch(`${API_URL}/api/admin/onboarding/${appId}/decision`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          decision,
          adminNotes: adminNotesByApp[appId] || "",
          forceCountryOverride: Boolean(forceOverrideByApp[appId]),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAdminFeedback(data.error || "No se pudo procesar la decisión.");
        return;
      }
      setAdminFeedback(data.message);
      await loadAdminApplications();
      await refreshUserAccess();
    } catch (err) {
      setAdminFeedback(`Error en decisión admin: ${err.message}`);
    }
  }

  async function handleSendBestOffer(e) {
    e.preventDefault();
    setOfferFeedback("");
    if (!selectedItem) return;

    const amountNum = parseFloat(offerAmountInput);
    const qtyNum = parseInt(offerQtyInput || "1", 10);

    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setOfferFeedback(`Ingresa una oferta válida en ${country.currency}.`);
      return;
    }

    if (!acceptedOfferLegal) {
      setOfferFeedback(
        "Debes aceptar las cláusulas legales, comisiones e impuestos antes de enviar tu oferta."
      );
      return;
    }

    if (!API_URL) {
      setOfferFeedback(
        "Configura VITE_API_URL para guardar la oferta en Supabase y notificar al vendedor."
      );
      return;
    }

    try {
      const res = await fetch(
        `${API_URL}/api/listings/${selectedItem.dbId || selectedItem.id}/offers`,
        {
          method: "POST",
          headers: buildAuthHeaders(),
          body: JSON.stringify({
            offerAmount: amountNum,
            quantity: qtyNum > 0 ? qtyNum : 1,
            buyerMessage: offerMsgInput.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setOfferFeedback(data.error || "No se pudo enviar la oferta.");
        return;
      }
      setOfferFeedback(
        `${data.message} ${
          data.sellerEmail ? `Notificación destinada a: ${data.sellerEmail}.` : ""
        }`
      );
      setOfferAmountInput("");
      setOfferMsgInput("");
      setAcceptedOfferLegal(false);
      await loadMyOffers();
      if (data.offer?.id) {
        await handleOpenOfferTimeline(data.offer.id);
      }
    } catch (err) {
      setOfferFeedback(`Error enviando oferta: ${err.message}`);
    }
  }

  async function handleOpenOfferTimeline(offerId) {
    if (!API_URL || !offerId) return;
    try {
      const res = await fetch(`${API_URL}/api/offers/${offerId}/timeline`, {
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      setActiveOfferTimeline(data);
      setAiOfferResult(null);
    } catch {
      // Ignorar error de red
    }
  }

  async function handleSendCounterOffer(e) {
    e.preventDefault();
    if (!activeOfferTimeline?.offer?.id || !API_URL) return;
    const val = parseFloat(counterAmountInput);
    if (!Number.isFinite(val) || val <= 0) return;

    try {
      const res = await fetch(
        `${API_URL}/api/offers/${activeOfferTimeline.offer.id}/counter`,
        {
          method: "POST",
          headers: buildAuthHeaders(),
          body: JSON.stringify({
            counterAmount: val,
            note: counterNoteInput.trim(),
          }),
        }
      );
      const data = await res.json();
      if (res.ok) {
        setCounterAmountInput("");
        setCounterNoteInput("");
        await handleOpenOfferTimeline(activeOfferTimeline.offer.id);
        await loadMyOffers();
      } else {
        setOfferFeedback(data.error || "No se pudo contraofertar.");
      }
    } catch (err) {
      setOfferFeedback(err.message);
    }
  }

  async function handleRespondOffer(action) {
    if (!activeOfferTimeline?.offer?.id || !API_URL) return;
    try {
      const res = await fetch(
        `${API_URL}/api/offers/${activeOfferTimeline.offer.id}/respond`,
        {
          method: "POST",
          headers: buildAuthHeaders(),
          body: JSON.stringify({ action, note: counterNoteInput.trim() }),
        }
      );
      const data = await res.json();
      if (res.ok) {
        await handleOpenOfferTimeline(activeOfferTimeline.offer.id);
        await loadMyOffers();
      } else {
        setOfferFeedback(data.error || "No se pudo responder la oferta.");
      }
    } catch (err) {
      setOfferFeedback(err.message);
    }
  }

  // Subida real de foto del producto a Wasabi S3 (/api/listings/upload-image)
  async function handleUploadListingImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageUploadError("");

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setImageUploadError("Formato inválido. Usa una imagen JPG, PNG o WEBP.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setImageUploadError("La imagen supera el límite de 10 MB.");
      return;
    }

    if (!API_URL) {
      const localUrl = URL.createObjectURL(file);
      setUploadedImageUrl(localUrl);
      setUploadedImageKey("");
      setUploadedImageSha("local-preview");
      return;
    }

    if (!currentUser?.id) {
      setImageUploadError("Inicia sesión con tu cuenta de vendedor para subir fotos.");
      return;
    }

    setIsUploadingImage(true);
    try {
      const form = new FormData();
      form.append("image", file);

      // Sin Content-Type manual para que el navegador genere el boundary multipart
      const res = await fetch(`${API_URL}/api/listings/upload-image`, {
        method: "POST",
        headers: buildJwtHeaders(),
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo subir la imagen al servidor.");
      }

      setUploadedImageUrl(data.imageUrl || "");
      setUploadedImageKey(data.imageKey || "");
      setUploadedImageSha(data.sha256 || "");
    } catch (err) {
      setImageUploadError(err.message);
    } finally {
      setIsUploadingImage(false);
    }
  }

  async function handlePublishListing(e) {
    e.preventDefault();
    setPublishError("");
    setPublishSuccess("");

    const parsedPrice = parseFloat(newPriceLocal);
    const parsedMinOffer = newMinOfferLocal ? parseFloat(newMinOfferLocal) : null;
    const parsedShipping = parseFloat(newShippingLocal || "0");
    const paypalToUse = (newPaypalAccount || currentUser?.paypalAccount || "").trim();
    const emailToCheck = (currentUser?.email || subEmail || paypalToUse || "")
      .trim()
      .toLowerCase();

    if (!newTitle.trim() || !newBrand.trim()) {
      setPublishError("Ingresa el título y la marca o responsable de la publicación.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setPublishError(
        `Ingresa un precio o tarifa válida mayor a 0 en ${country.currency}.`
      );
      return;
    }
    if (!Number.isFinite(parsedShipping) || parsedShipping < 0) {
      setPublishError(
        `El costo de envío no puede ser negativo en ${country.currency}.`
      );
      return;
    }
    if (!paypalToUse || !paypalToUse.includes("@")) {
      setPublishError(
        "Ingresa un correo/cuenta de PayPal válido para recibir o gestionar pagos."
      );
      return;
    }
    if (!acceptedPublishLegal) {
      setPublishError(
        "Debes aceptar las cláusulas legales de vendedor, comisiones, impuestos y retención hasta entrega antes de publicar."
      );
      return;
    }

    const needsAuctionSubscription =
      newMode.includes("Subasta") || newMode.includes("Live");

    if (needsAuctionSubscription && API_URL && !isAdminSession) {
      const subData = await refreshSubscriptionAccess(emailToCheck);
      if (!subData?.canCreateAuction) {
        setPublishError(
          "Para publicar en modalidad Subasta o Live necesitas una suscripción activa de subastador pagada con PayPal y validación del administrador."
        );
        return;
      }
    }

    // En producción guardamos la publicación directamente en PostgreSQL
    if (API_URL) {
      if (!currentUser?.id) {
        setPublishError(
          "Inicia sesión con tu cuenta de vendedor aprobada para publicar."
        );
        return;
      }

      setIsPublishing(true);
      try {
        const res = await fetch(`${API_URL}/api/listings`, {
          method: "POST",
          headers: buildAuthHeaders(),
          body: JSON.stringify({
            title: newTitle.trim(),
            categorySlug: newCategory,
            description:
              newSpec.trim() ||
              `Publicado para ${country.name} (${country.currency})`,
            price: parsedPrice,
            startingBid: parsedPrice,
            shippingAmount: parsedShipping,
            depositAmount:
              newCategory === "Alquiler de Vehículos" ||
              newCategory === "Casas de Playa"
                ? Number((120 * country.rate).toFixed(2))
                : 0,
            brand: newBrand.trim(),
            specText:
              newSpec.trim() ||
              `Publicado para ${country.name} (${country.currency})`,
            modeLabel: newMode,
            imageUrl: uploadedImageUrl || getCategoryImage(newCategory),
            imageStorageKey: uploadedImageKey || "",
            isLiveAuction: newMode.includes("Live"),
            countryCode: country.code,
            currencyCode: country.currency,
            paypalAccount: paypalToUse,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          setPublishError(
            data.error || "No se pudo guardar la publicación en el servidor."
          );
          return;
        }

        const savedUi = mapDbListingToUi(data.listing, country);
        setListings((prev) => [savedUi, ...prev]);
        setSelectedItemId(savedUi.id);
        setPublishSuccess(
          `Publicación "${savedUi.title}" guardada en PostgreSQL para ${country.name} (${country.currency}).`
        );

        addLog({
          type: "ALTA_PUBLICACION",
          actor: currentUser.email,
          detail: `Alta real #${savedUi.dbId} "${savedUi.title}" (${savedUi.mode}) en "${savedUi.category}" (${country.currency}).`,
        });

        setNewTitle("");
        setNewBrand("");
        setNewSpec("");
        setNewPriceLocal("");
        setNewMinOfferLocal("");
        setNewShippingLocal("0");
        setNewPaypalAccount("");
        setUploadedImageUrl("");
        setUploadedImageKey("");
        setUploadedImageSha("");
        setImageUploadError("");
        setAcceptedPublishLegal(false);
        setAiDraftResult(null);
        return;
      } catch (err) {
        setPublishError(`Error de red guardando publicación: ${err.message}`);
        return;
      } finally {
        setIsPublishing(false);
      }
    }

    // Respaldo solo cuando no existe VITE_API_URL (vista previa sin backend)
    const createdItem = {
      id: `pub-${Date.now()}`,
      title: newTitle.trim(),
      category: newCategory,
      mode: newMode,
      listingFormat:
        newMode === "Mejor oferta"
          ? "BEST_OFFER"
          : newMode === "Compra directa y Mejor oferta"
          ? "BUY_IT_NOW_AND_OFFER"
          : newMode === "Venta directa"
          ? "BUY_IT_NOW"
          : "AUCTION",
      allowsBestOffer: newMode.includes("oferta") || newMode.includes("Oferta"),
      minOfferUsd: parsedMinOffer ? parsedMinOffer / country.rate : null,
      condition: newCondition,
      brand: newBrand.trim(),
      materialOrSpec:
        newSpec.trim() || `Publicado para ${country.name} (${country.currency})`,
      locationText: `Cobertura ${country.name}`,
      basePriceUsd: parsedPrice / country.rate,
      shippingUsd: parsedShipping / country.rate,
      depositUsd:
        newCategory === "Alquiler de Vehículos" || newCategory === "Casas de Playa"
          ? 120
          : 0,
      bidsCount: 0,
      timeLeft: newMode.includes("Subasta") ? "04:00" : "Disponible",
      status: newMode.includes("Live") ? "LIVE" : "DISPONIBLE",
      paypalAccount: paypalToUse,
      image: uploadedImageUrl || getCategoryImage(newCategory),
    };

    setListings((prev) => [createdItem, ...prev]);
    setSelectedItemId(createdItem.id);
    setPublishSuccess(
      `Publicación "${createdItem.title}" agregada localmente para ${country.name} (${country.currency}).`
    );

    setNewTitle("");
    setNewBrand("");
    setNewSpec("");
    setNewPriceLocal("");
    setNewMinOfferLocal("");
    setNewShippingLocal("0");
    setNewPaypalAccount("");
    setUploadedImageUrl("");
    setUploadedImageKey("");
    setUploadedImageSha("");
    setAcceptedPublishLegal(false);
    setAiDraftResult(null);
  }

  function handleLiveWinnerPaymentFallback(item, usdAmount, method = "PAYPAL") {
    const targetItem = item || selectedItem;
    if (!targetItem) return;
    setWonModalData(null);
    if (method === "WALLET") {
      setView("wallet");
      return;
    }
    setCheckoutPaymentMethod("PAYPAL");
    const fallbackTotal =
      Number(usdAmount) > 0
        ? Number(usdAmount)
        : (activeBidByItem[targetItem.id] || targetItem.basePriceUsd || 0) +
          (targetItem.shippingUsd || activeCarrier.baseRateUsd || 0);
    openCheckoutForItem(targetItem, fallbackTotal);
  }

  function isVehicleItemClient(item) {
    if (!item) return false;
    const raw = `${item.category || ""} ${item.title || ""} ${item.mode || ""}`.toLowerCase();
    return /veh[ií]culo|auto|carro|car|moto|truck|cami[oó]n|suv|pickup/.test(raw);
  }

  function openCheckoutForItem(item, customUsdTotal = null) {
    if (!item) return;
    if (isVehicleItemClient(item) && !vehicleImporterVerified?.consentHash) {
      setPendingVehicleCheckoutItem({ item, customUsdTotal });
      setShowVehicleImportModal(true);
      return;
    }
    setSelectedItemId(item.id);
    const fallbackTotal =
      (activeBidByItem[item.id] || item.basePriceUsd) +
      (item.shippingUsd || activeCarrier.baseRateUsd || 0);
    setCheckoutAmountUsd(customUsdTotal !== null ? customUsdTotal : fallbackTotal);
    setCheckoutShippingAddress(
      currentUser?.address || currentUser?.address_line || country.shippingAddress || ""
    );
    setAcceptedPolicies(false);
    setCheckoutError("");
    setPaymentSuccess(false);
    setPaypalReceipt(null);
    trackBehaviorEvent("CHECKOUT_START", {
      categorySlug: item.category || "",
      listingId: item.dbId || item.id,
    });
    const totalUsdForPixel =
      customUsdTotal !== null ? customUsdTotal : fallbackTotal;
    trackMarketingEvent("InitiateCheckout", {
      contentId: item.dbId || item.id,
      contentName: item.title,
      contentCategory: item.category,
      value: Number((totalUsdForPixel * country.rate).toFixed(2)),
      currency: country.currency,
    });
    setView("checkout");
  }

  // Cobro REAL con PayPal Orders v2 (/api/orders/paypal/create -> redirect approveUrl -> /capture)
  async function handleConfirmPayPalPayment(e) {
    e.preventDefault();
    setCheckoutError("");

    if (!selectedItem) {
      setCheckoutError("No hay ningún artículo seleccionado para pagar.");
      return;
    }
    if (!acceptedPolicies) {
      setCheckoutError(
        "Debes aceptar las cláusulas legales, comisiones, impuestos y políticas de SubastaLatam antes de pagar con PayPal."
      );
      return;
    }

    const cleanAddress = (
      checkoutShippingAddress ||
      currentUser?.address ||
      country.shippingAddress ||
      ""
    ).trim();
    if (cleanAddress.length < 6) {
      setCheckoutError("Ingresa una dirección de entrega válida antes de pagar.");
      return;
    }

    if (!API_URL) {
      setCheckoutError(
        "Configura VITE_API_URL en Render apuntando a tu backend para procesar pagos reales con PayPal."
      );
      return;
    }

    if (!currentUser?.id) {
      setCheckoutError("Inicia sesión con tu cuenta aprobada para pagar con PayPal.");
      setView("auth");
      return;
    }

    if (!selectedItem.dbId) {
      setCheckoutError(
        "Este artículo no está sincronizado en PostgreSQL. Actualiza el catálogo e intenta nuevamente."
      );
      return;
    }

    setIsProcessingPayPal(true);
    try {
      const itemAmountLocal = Number((effectiveSubtotalUsd * country.rate).toFixed(2));
      const shippingAmountLocal = Number((shippingUsd * country.rate).toFixed(2));

      const res = await fetch(`${API_URL}/api/orders/paypal/create`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          listingId: selectedItem.dbId,
          saleChannel: resolveSaleChannel(selectedItem),
          shippingAddress: cleanAddress,
          billingFullName: billingSameAsShipping
            ? getUserDisplayName(currentUser)
            : (checkoutBillingFullName.trim() || getUserDisplayName(currentUser)),
          billingTaxId: (checkoutBillingTaxId || "CF").trim(),
          billingAddress: billingSameAsShipping
            ? cleanAddress
            : (checkoutBillingAddress.trim() || cleanAddress),
          billingCountryCode: country.code,
          carrierName: activeCarrier.companyName,
          committedEtaText: activeCarrier.eta || "24 a 72 horas",
          commissionRatePercent:
            checkoutLegalPreview.financialBreakdownUsd.platformCommissionPercent,
          legalConsentHash: lastLegalConsent?.consentHash || "",
          overrideItemAmount: itemAmountLocal,
          overrideShippingAmount: shippingAmountLocal,
          usdExchangeRate: country.rate,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.approveUrl || !data.paypalOrderId) {
        throw new Error(
          data.error || "No se pudo crear la orden de cobro real en PayPal."
        );
      }

      sessionStorage.setItem(PENDING_PAYPAL_ORDER_KEY, data.paypalOrderId);

      addLog({
        type: "ORDEN_PAYPAL_REDIRIGIDA",
        actor: currentUser.email,
        detail: `Orden PayPal ${data.paypalOrderId} creada por ${data.chargedCurrency} ${data.chargedAmount} para "${selectedItem.title}".`,
      });

      window.location.href = data.approveUrl;
    } catch (err) {
      setCheckoutError(err.message);
      setIsProcessingPayPal(false);
    }
  }

  function handleToggleListingStatus(id) {
    setListings((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextStatus = item.status === "PAUSADO" ? "DISPONIBLE" : "PAUSADO";
        addLog({
          type: "ADMIN_LOTE",
          actor: currentUser?.email || DEFAULT_ADMIN_EMAIL,
          detail: `Cambio de estado de "${item.title}" a ${nextStatus}.`,
        });
        return { ...item, status: nextStatus };
      })
    );
  }

  function handleToggleCarrierStatus(id) {
    setCarriers((prev) =>
      prev.map((car) => {
        if (car.id !== id) return car;
        const nextStatus = car.status === "Aprobado" ? "Observado" : "Aprobado";
        addLog({
          type: "ADMIN_COURIER",
          actor: currentUser?.email || DEFAULT_ADMIN_EMAIL,
          detail: `Transportista "${car.companyName}" marcado como ${nextStatus}.`,
        });
        return { ...car, status: nextStatus };
      })
    );
  }

  const shippingUsd = !selectedItem
    ? 0
    : selectedItem.category === "Alquiler de Vehículos" ||
      selectedItem.category === "Casas de Playa" ||
      selectedItem.category === "Venta de Casas"
    ? 0
    : activeCarrier.baseRateUsd || selectedItem.shippingUsd || 0;

  const effectiveSubtotalUsd =
    checkoutAmountUsd !== null
      ? Math.max(0, checkoutAmountUsd - shippingUsd)
      : currentBidUsd;
  const computedTotalUsd =
    checkoutAmountUsd !== null ? checkoutAmountUsd : currentBidUsd + shippingUsd;

  const checkoutCategoryId = resolveFeeCategoryId(
    selectedItem?.category,
    selectedItem?.mode,
    selectedItem?.status
  );
  const checkoutOperationType = resolveOperationType(selectedItem);
  const activePlanId = subscriptionAccess.planCode || "CATALOG_FREE";

  const checkoutLegalPreview = useMemo(
    () =>
      buildTransactionClauses({
        countryCode: country.code,
        role: "BUYER",
        operationType: checkoutOperationType,
        planId: activePlanId,
        categoryId: checkoutCategoryId,
        grossAmountUsd: effectiveSubtotalUsd,
        shippingUsd,
      }),
    [
      country.code,
      checkoutOperationType,
      activePlanId,
      checkoutCategoryId,
      effectiveSubtotalUsd,
      shippingUsd,
    ]
  );

  const selectedSubPlan =
    SELLER_PLANS.find((p) => p.code === selectedSubPlanCode) || SELLER_PLANS[0];

  const publishGrossUsd =
    Number.isFinite(parseFloat(newPriceLocal)) && parseFloat(newPriceLocal) > 0
      ? parseFloat(newPriceLocal) / country.rate
      : 0;
  const publishShippingUsd =
    Number.isFinite(parseFloat(newShippingLocal)) && parseFloat(newShippingLocal) > 0
      ? parseFloat(newShippingLocal) / country.rate
      : 0;
  const publishCategoryId = resolveFeeCategoryId(newCategory, newMode);
  const publishOperationType =
    newMode === "Alquiler" ||
    publishCategoryId === "REAL_ESTATE_SALE" ||
    publishCategoryId === "REAL_ESTATE_RENTAL"
      ? "DEPOSIT_RESERVATION"
      : "AUCTION_PURCHASE";

  const offerGrossUsd =
    Number.isFinite(parseFloat(offerAmountInput)) && parseFloat(offerAmountInput) > 0
      ? parseFloat(offerAmountInput) / country.rate
      : currentBidUsd;

  const allNavItems = [
    { id: "marketplace", label: "Marketplace", icon: null },
    { id: "subscriptions", label: "Suscripciones", icon: Crown },
    { id: "creators", label: "Creadores", icon: Share2 },
    { id: "live", label: "SubastaLatam Live", icon: Radio, isLive: true },
    { id: "high_value", label: "Live Casas y Vehículos", icon: Building2, isLive: true },
    { id: "analytics", label: "Analítica IA", icon: BarChart3 },
    { id: "offers", label: "Ofertas y Bitácora", icon: MessageSquare },
    { id: "purchases", label: "Mis compras", icon: PackageCheck },
    { id: "wallet", label: "Billetera Live", icon: Wallet },
    { id: "rentals", label: "Alquiler y Casas", icon: Building2 },
    { id: "publish", label: "Publicar", icon: PlusCircle },
    { id: "carriers", label: "Transporte", icon: Truck },
    { id: "support", label: "Soporte y Bitácoras", icon: Headphones },
    { id: "admin", label: "Admin", icon: LayoutDashboard },
  ];

  const buyerNavItems = [
    { id: "marketplace", label: "Marketplace", icon: null },
    { id: "live", label: "Subastas Live", icon: Radio, isLive: true },
    { id: "high_value", label: "Live Casas y Vehículos", icon: Building2, isLive: true },
    { id: "purchases", label: "Mis compras y Tracking", icon: PackageCheck },
    { id: "wallet", label: "Billetera Live", icon: Wallet },
    { id: "auth", label: "Mi cuenta", icon: ShieldCheck },
  ];

  const sellerNavItems = [
    { id: "marketplace", label: "Marketplace", icon: null },
    { id: "publish", label: "Publicar", icon: PlusCircle },
    { id: "live", label: "SubastaLatam Live", icon: Radio, isLive: true },
    { id: "purchases", label: "Mis ventas / Despacho", icon: PackageCheck },
    { id: "offers", label: "Ofertas y Bitácora", icon: MessageSquare },
    { id: "analytics", label: "Analítica IA", icon: BarChart3 },
    { id: "subscriptions", label: "Suscripciones", icon: Crown },
    { id: "auth", label: "Mi cuenta", icon: ShieldCheck },
  ];

  const carrierNavItems = [
    { id: "carriers", label: "Transporte y Cuadre", icon: Truck },
    { id: "support", label: "Soporte y Bitácoras", icon: Headphones },
    { id: "auth", label: "Mi cuenta", icon: ShieldCheck },
  ];

  const navItems = isAdminSession
    ? allNavItems
    : isCarrierRole
    ? carrierNavItems
    : isSellerRole
    ? sellerNavItems
    : buyerNavItems;

  const headerLabel = currentUser
    ? `${getUserDisplayName(currentUser).split(" ")[0] || "Cuenta"}${
        isAdminSession ? " · Admin" : ""
      }`
    : "Iniciar sesión / Registro";

  return (
    <div className="sl-shell">
      <header className="sl-header">
        <div className="sl-container sl-header-top">
          <button
            type="button"
            onClick={() => setView("marketplace")}
            className="sl-brand"
            style={{ gap: 10 }}
          >
            <img
              src="/logo-subastalatam.gif?v=1"
              alt="SubastaLatam"
              style={{
                height: 36,
                width: "auto",
                objectFit: "contain",
                display: "block",
              }}
            />
            <span className="sl-currency-pill">
              <Globe size={13} />
              {country.currency}
            </span>
          </button>

          <div className="sl-header-actions">
            <label className="sl-country-box">
              <span>{country.flag}</span>
              <select
                value={countryCode}
                onChange={(e) => {
                  setCountryCode(e.target.value);
                  setCheckoutAmountUsd(null);
                  setPaymentSuccess(false);
                  setPaypalReceipt(null);
                  setAcceptedPolicies(false);
                  setAcceptedPublishLegal(false);
                  setAcceptedSubLegal(false);
                  setAcceptedRegLegal(false);
                  setAcceptedOfferLegal(false);
                }}
                aria-label="Seleccionar país de Latinoamérica, Centroamérica, México o el Caribe"
                className="sl-country-select"
              >
                {Object.values(COUNTRIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                setAuthMessage("");
                setAuthError("");
                setView("auth");
              }}
              className="sl-btn sl-btn-light"
            >
              {currentUser ? (
                <ShieldCheck size={14} color="#059669" />
              ) : (
                <UserPlus size={14} />
              )}
              <span>{headerLabel}</span>
            </button>

            {currentUser && (
              <button
                type="button"
                onClick={() => {
                  setAuthMessage("");
                  setAuthError("");
                  setView("auth");
                }}
                className="sl-btn sl-btn-light"
                title="Ver o configurar tu forma de pago"
                style={{
                  borderColor: hasPaymentMethod ? "#10b981" : "#f59e0b",
                  color: hasPaymentMethod ? "#065f46" : "#92400e",
                }}
              >
                <Wallet size={14} />
                <span>{hasPaymentMethod ? "Pago listo" : "Forma de pago"}</span>
              </button>
            )}

            {currentUser && (
              <button
                type="button"
                onClick={() => handleLogout()}
                className="sl-btn sl-btn-light"
                title="Cerrar sesión"
              >
                <LogOut size={14} />
                <span>Salir</span>
              </button>
            )}

            {!isBuyerOnly && (
              <button
                type="button"
                onClick={() => setView("subscriptions")}
                className="sl-btn sl-btn-primary"
              >
                <Wallet size={14} />
                <span>Suscribirse</span>
              </button>
            )}
          </div>
        </div>

        <div className="sl-nav-wrap">
          <nav className="sl-container sl-nav">
            {navItems.map((tab) => {
              const Icon = tab.icon;
              const isActive = view === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === "publish") {
                      setPublishError("");
                      setPublishSuccess("");
                    }
                    setView(tab.id);
                  }}
                  className={`sl-nav-btn ${isActive ? "is-active" : ""} ${
                    tab.isLive ? "is-live" : ""
                  }`}
                >
                  {Icon && <Icon size={14} />}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="sl-main">
        <div className="sl-container">
          {view === "creators" && (
            <AffiliateCreatorStudio
              currentUser={currentUser}
              isAdmin={isAdminSession}
              country={country}
              onGoToAuth={() => {
                setAuthMessage("");
                setAuthError("");
                setView("auth");
              }}
              onNotify={(msg) =>
                addLog({
                  type: "PROGRAMA_CREADORES",
                  actor: activeActorEmail,
                  detail: msg,
                })
              }
            />
          )}

          {view === "wallet" && (
            <WalletPowerPanel
              apiUrl={API_URL}
              currentUser={currentUser}
              country={country}
              onGoToAuth={() => {
                setAuthMessage("");
                setAuthError("");
                setView("auth");
              }}
              onNotify={(msg) =>
                addLog({
                  type: "BILLETERA_LIVE",
                  actor: activeActorEmail,
                  detail: msg,
                })
              }
            />
          )}

                    {view === "subscriptions" && (
            <div className="sl-stack">
              <div className="sl-panel sl-stack" style={{ gap: 14 }}>
                <div>
                  <p className="sl-card-cat" style={{ color: "var(--accent)" }}>
                    Planes para Clientes Subastadores · {country.flag} {country.name} (
                    {country.currency})
                  </p>
                  <h1 className="sl-section-title">
                    Activa tu suscripción con PayPal para crear subastas
                  </h1>
                  <p className="sl-section-sub">
                    Estado actual: <strong>{subscriptionAccess.status}</strong>
                    {subscriptionAccess.planCode
                      ? ` · Plan: ${subscriptionAccess.planCode}`
                      : ""}
                  </p>
                </div>

                {!API_URL && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 12,
                      background: "#fffbeb",
                      borderColor: "#fcd34d",
                      color: "#92400e",
                      fontSize: 12,
                    }}
                  >
                    Configura <code>VITE_API_URL</code> en tu servicio frontend de Render
                    apuntando a tu backend para procesar suscripciones reales con PayPal.
                  </div>
                )}

                {subStatusMessage && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 12,
                      background: "#eff6ff",
                      borderColor: "#bfdbfe",
                      color: "#1e3a8a",
                      fontSize: 12.5,
                    }}
                  >
                    {subStatusMessage}
                  </div>
                )}

                <div className="sl-grid-2" style={{ gap: 12 }}>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Nombre completo o negocio *
                    </label>
                    <input
                      type="text"
                      value={subFullName}
                      onChange={(e) => setSubFullName(e.target.value)}
                      placeholder="Nombre del cliente subastador"
                      className="sl-input"
                    />
                  </div>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Correo electrónico *
                    </label>
                    <input
                      type="email"
                      value={subEmail}
                      onChange={(e) => setSubEmail(e.target.value)}
                      placeholder="cliente@correo.com"
                      className="sl-input"
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => refreshSubscriptionAccess(subEmail)}
                    className="sl-btn sl-btn-light"
                  >
                    Verificar estado de suscripción
                  </button>
                  <select
                    value={selectedSubPlanCode}
                    onChange={(e) => {
                      setSelectedSubPlanCode(e.target.value);
                      setAcceptedSubLegal(false);
                    }}
                    aria-label="Plan seleccionado para revisar cláusulas"
                    className="sl-select"
                    style={{ maxWidth: 260 }}
                  >
                    {SELLER_PLANS.map((p) => (
                      <option key={p.code} value={p.code}>
                        Cláusulas del plan: {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <LegalTermsGate
                countryCode={country.code}
                role="SELLER"
                operationType="SUBSCRIPTION_ACTIVATION"
                planId={selectedSubPlan.code}
                categoryId="LIVE_AUCTION"
                grossAmountUsd={selectedSubPlan.priceUsd}
                shippingUsd={0}
                accessState={currentUser ? accessState : null}
                accepted={acceptedSubLegal}
                onAcceptedChange={setAcceptedSubLegal}
                onConsentRecorded={handleRecordLegalConsent}
              />

              <div className="sl-grid-2" style={{ gap: 20 }}>
                {SELLER_PLANS.map((plan) => {
                  const isSelected = selectedSubPlanCode === plan.code;
                  return (
                    <article
                      key={plan.code}
                      className="sl-card"
                      style={
                        isSelected
                          ? {
                              borderColor: "var(--brand)",
                              boxShadow: "0 0 0 2px rgba(37,99,235,0.12)",
                            }
                          : undefined
                      }
                    >
                      <div className="sl-card-body">
                        <p className="sl-card-cat">{plan.code}</p>
                        <h2 className="sl-card-title" style={{ fontSize: 18 }}>
                          {plan.name}
                        </h2>
                        <p className="sl-card-desc">{plan.description}</p>
                        <p className="sl-card-meta">
                          Máximo subastas activas:{" "}
                          <strong>{plan.maxActiveAuctions}</strong> · Live:{" "}
                          <strong>{plan.allowsLive ? "Incluido" : "No incluido"}</strong> ·
                          Comisión base: <strong>{plan.commissionRatePercent}%</strong> (-
                          {plan.commissionDiscountPercent}% desc.)
                        </p>
                      </div>
                      <div className="sl-card-foot">
                        <p className="sl-price-label">Tarifa mensual en {country.currency}</p>
                        <p className="sl-price">
                          {formatCountryMoney(plan.priceUsd, country)}
                        </p>
                        <button
                          type="button"
                          disabled={isSubscribing}
                          onClick={() => handleStartSellerSubscription(plan.code)}
                          className="sl-btn sl-btn-primary"
                          style={{ width: "100%" }}
                        >
                          <Wallet size={14} />
                          {isSubscribing
                            ? "Redirigiendo a PayPal..."
                            : isSelected
                            ? `Suscribirse con PayPal (${plan.name})`
                            : `Seleccionar ${plan.name} y revisar cláusulas`}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {view === "marketplace" && (
            <div className="sl-stack">
              <section className="sl-hero">
                <div>
                  <div className="sl-hero-tag">
                    <Sparkles size={14} />
                    <span>
                      {country.region} · {country.flag} {country.name} · Pagos en{" "}
                      {country.currency} con PayPal (
                      {runtimeConfig.paypalEnv === "live" ? "LIVE" : "SANDBOX"})
                    </span>
                  </div>
                  <h1>
                    Subastas, Live, Mejor Oferta, Vehículos, Moda y Casas en{" "}
                    <span>{country.name}</span>
                  </h1>
                  <p>
                    Compra directa, puja en tiempo real con cobro automático en Live y
                    prueba verificable SHA-256, negocia con <strong>Mejor oferta</strong> y
                    gestiona envíos en{" "}
                    <strong>
                      {country.symbol} ({country.currency})
                    </strong>{" "}
                    con custodia hasta entrega confirmada y analítica IA.
                  </p>
                  <div className="sl-hero-actions">
                    <button
                      type="button"
                      onClick={() => setView("live")}
                      className="sl-btn sl-btn-live"
                    >
                      <Radio size={15} />
                      Entrar a Live ({country.code})
                    </button>
                    <button
                      type="button"
                      onClick={() => setView("creators")}
                      className="sl-btn sl-btn-light"
                    >
                      <Share2 size={15} />
                      Programa Creadores
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPublishError("");
                        setPublishSuccess("");
                        setView("publish");
                      }}
                      className="sl-btn sl-btn-ghost-white"
                    >
                      Publicar lote
                    </button>
                  </div>
                </div>

                <div className="sl-hero-stats">
                  <div className="sl-stat-card">
                    <p className="sl-stat-label">Moneda local activa</p>
                    <p className="sl-stat-value">
                      {country.symbol} · {country.currency}
                    </p>
                    <p className="sl-stat-sub">Conversión automática por país</p>
                  </div>
                  <div className="sl-stat-card">
                    <p className="sl-stat-label">Estado de validación</p>
                    <p className="sl-stat-value">{accessState.account_status}</p>
                    <p className="sl-stat-sub">
                      {accessState.can_buy
                        ? "Compra y ofertas habilitadas"
                        : "Requiere validación admin para comprar"}
                    </p>
                  </div>
                  <div className="sl-stat-card">
                    <p className="sl-stat-label">Pasarela y Catálogo</p>
                    <p className="sl-stat-value">
                      {runtimeConfig.paypalEnv === "live"
                        ? "PayPal LIVE"
                        : "PayPal Sandbox"}
                    </p>
                    <p className="sl-stat-sub">
                      {runtimeConfig.productionCleanMode
                        ? "PostgreSQL + Custodia Escrow"
                        : "Modo vista previa"}
                    </p>
                  </div>
                </div>
              </section>

              <section className="sl-panel sl-stack" style={{ gap: 12 }}>
                <div className="sl-search-row">
                  <div className="sl-search-wrap">
                    <Search size={16} className="sl-search-icon" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={`Buscar vehículos, ropa, servicios, casas o subastas en ${country.name} (${country.currency})...`}
                      className="sl-input sl-input-search"
                    />
                  </div>
                  {(searchQuery ||
                    selectedFormatFilter !== "ALL" ||
                    selectedConditionFilter !== "ALL" ||
                    maxPriceLocalFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setSelectedFormatFilter("ALL");
                        setSelectedConditionFilter("ALL");
                        setMaxPriceLocalFilter("");
                      }}
                      className="sl-btn sl-btn-light"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>

                <div className="sl-grid-3" style={{ gap: 10 }}>
                  <select
                    value={selectedFormatFilter}
                    onChange={(e) => setSelectedFormatFilter(e.target.value)}
                    aria-label="Filtrar por modalidad de compra"
                    className="sl-select"
                  >
                    <option value="ALL">Modalidad: Todas</option>
                    <option value="Subasta / Live">Subasta / Live</option>
                    <option value="Venta directa">Compra directa / PayPal</option>
                    <option value="Mejor oferta">Mejor oferta</option>
                    <option value="Compra directa y Mejor oferta">
                      Compra directa y Mejor oferta
                    </option>
                    <option value="Alquiler">Alquiler</option>
                  </select>

                  <select
                    value={selectedConditionFilter}
                    onChange={(e) => setSelectedConditionFilter(e.target.value)}
                    aria-label="Filtrar por condición"
                    className="sl-select"
                  >
                    <option value="ALL">Condición: Todas</option>
                    <option value="Nuevo">Nuevo</option>
                    <option value="Usado">Usado</option>
                    <option value="Disponible">Disponible / Servicio</option>
                  </select>

                  <input
                    type="number"
                    step="any"
                    value={maxPriceLocalFilter}
                    onChange={(e) => setMaxPriceLocalFilter(e.target.value)}
                    placeholder={`Precio máximo (${country.currency})`}
                    className="sl-input"
                  />
                </div>

                <div className="sl-cats">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`sl-cat-btn ${
                        selectedCategory === cat ? "is-active" : ""
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </section>

              <section>
                <div className="sl-section-head">
                  <div>
                    <h2 className="sl-section-title">
                      {showAllCountriesCatalog
                        ? "Publicaciones en toda Latinoamérica"
                        : `Publicaciones en ${country.flag} ${country.name}`}
                    </h2>
                    <p className="sl-section-sub">
                      {listingsLoading
                        ? "Sincronizando catálogo real..."
                        : `${filteredListings.length} publicación(es) disponible(s) · Precios en ${country.currency}`}
                    </p>
                  </div>
                  {API_URL && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        onClick={() => setShowAllCountriesCatalog((v) => !v)}
                      >
                        <Globe size={14} />
                        {showAllCountriesCatalog
                          ? `Solo ${country.name}`
                          : "Ver todos los países"}
                      </button>
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        onClick={() =>
                          loadCatalogListings(countryCode, showAllCountriesCatalog)
                        }
                        disabled={listingsLoading}
                      >
                        <RefreshCw size={14} />
                        Actualizar
                      </button>
                    </div>
                  )}
                </div>

                {listingsError && (
                  <div
                    className="sl-panel"
                    style={{
                      marginBottom: 14,
                      background: "#fff1f2",
                      borderColor: "#fecdd3",
                      color: "#9f1239",
                      fontSize: 13,
                    }}
                  >
                    {listingsError}
                  </div>
                )}

                {!listingsLoading && filteredListings.length === 0 ? (
                  <div
                    className="sl-panel sl-stack"
                    style={{
                      alignItems: "center",
                      textAlign: "center",
                      padding: 36,
                      gap: 12,
                    }}
                  >
                    <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                      Aún no hay publicaciones activas{" "}
                      {showAllCountriesCatalog ? "en el catálogo" : `en ${country.name}`}
                    </h3>
                    <p className="sl-card-desc" style={{ maxWidth: 480, margin: 0 }}>
                      El catálogo está conectado en modo producción limpio sin datos de
                      prueba. Publica el primer producto con foto real o cambia el filtro
                      para ver otros países.
                    </p>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => {
                          setPublishError("");
                          setPublishSuccess("");
                          setView("publish");
                        }}
                        className="sl-btn sl-btn-primary"
                      >
                        <PlusCircle size={15} />
                        Publicar primer producto
                      </button>
                      {!showAllCountriesCatalog && API_URL && (
                        <button
                          type="button"
                          onClick={() => setShowAllCountriesCatalog(true)}
                          className="sl-btn sl-btn-light"
                        >
                          Ver todos los países
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="sl-grid-3">
                    {filteredListings.map((item) => {
                      const bidUsd = activeBidByItem[item.id] || item.basePriceUsd;
                      const isWatched = watchlist.includes(item.id);
                      return (
                        <article key={item.id} className="sl-card">
                          <div>
                            <div className="sl-card-media">
                              <img src={item.image} alt={item.title} />
                              <div className="sl-badges">
                                <span className="sl-badge">{item.mode}</span>
                                <span
                                  className={`sl-badge ${
                                    item.status === "LIVE"
                                      ? "sl-badge-live"
                                      : "sl-badge-ok"
                                  }`}
                                >
                                  {item.status}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleWatchlist(item.id)}
                                aria-label="Guardar en seguimiento"
                                className="sl-fav-btn"
                              >
                                <Heart
                                  size={15}
                                  color={isWatched ? "#e11d48" : "#334155"}
                                  fill={isWatched ? "#e11d48" : "none"}
                                />
                              </button>
                            </div>

                            <div className="sl-card-body">
                              <p className="sl-card-cat">
                                {item.category} · {item.countryCode || country.code}
                              </p>
                              <h3 className="sl-card-title">{item.title}</h3>
                              <p className="sl-card-desc">{item.materialOrSpec}</p>
                              <p className="sl-card-meta">
                                {item.timeLeft} · {item.brand}
                              </p>
                            </div>
                          </div>

                          <div className="sl-card-foot">
                            <p className="sl-price-label">
                              {item.unitLabel
                                ? `Tarifa por ${item.unitLabel}`
                                : "Precio / Puja actual"}
                            </p>
                            <p className="sl-price">
                              {formatCountryMoney(bidUsd, country)}
                            </p>
                            <div className="sl-card-actions">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedItemId(item.id);
                                  setOfferFeedback("");
                                  setAcceptedOfferLegal(false);
                                  trackBehaviorEvent("VIEW_LISTING", {
                                    categorySlug: item.category || "",
                                    listingId: item.dbId || item.id,
                                  });
                                  trackMarketingEvent("ViewContent", {
                                    contentId: item.dbId || item.id,
                                    contentName: item.title,
                                    contentCategory: item.category,
                                    value: Number((bidUsd * country.rate).toFixed(2)),
                                    currency: country.currency,
                                  });
                                  setView("item");
                                }}
                                className="sl-btn sl-btn-dark"
                              >
                                Ver / Ofertar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedItemId(item.id);
                                  setView("live");
                                }}
                                className="sl-btn sl-btn-live"
                              >
                                Live
                              </button>
                              <button
                                type="button"
                                onClick={() => openCheckoutForItem(item, null)}
                                className="sl-btn sl-btn-primary"
                              >
                                PayPal
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {view === "item" && (
            <div className="sl-stack">
              <button
                type="button"
                onClick={() => setView("marketplace")}
                className="sl-btn sl-btn-light"
                style={{ width: "fit-content" }}
              >
                <ArrowLeft size={15} />
                Volver al Marketplace
              </button>

              {!selectedItem ? (
                <div className="sl-panel">
                  <p className="sl-card-desc">
                    Selecciona una publicación desde el Marketplace para ver sus detalles.
                  </p>
                </div>
              ) : (
                <>
                  <div className="sl-panel sl-grid-2" style={{ gap: 28, padding: 24 }}>
                    <div className="sl-card-media" style={{ height: 360, borderRadius: 14 }}>
                      <img src={selectedItem.image} alt={selectedItem.title} />
                    </div>
                    <div
                      className="sl-stack"
                      style={{ gap: 14, justifyContent: "space-between" }}
                    >
                      <div>
                        <span className="sl-currency-pill">
                          {selectedItem.category} · {selectedItem.mode} · {country.name}
                        </span>
                        <h1 style={{ margin: "12px 0 8px", fontSize: 24, fontWeight: 900 }}>
                          {selectedItem.title}
                        </h1>
                        <p style={{ margin: 0, color: "var(--muted)", fontSize: 13.5 }}>
                          {selectedItem.materialOrSpec}
                        </p>
                        <div
                          className="sl-panel"
                          style={{ marginTop: 14, background: "var(--surface-soft)" }}
                        >
                          <p className="sl-price-label">Valor en {country.currency}</p>
                          <p className="sl-price" style={{ margin: "4px 0 0", fontSize: 22 }}>
                            {formatCountryMoney(currentBidUsd, country)}
                          </p>
                        </div>
                      </div>

                      {!accessState.can_buy && (
                        <div
                          className="sl-panel"
                          style={{
                            padding: 12,
                            background: "#fffbeb",
                            borderColor: "#fcd34d",
                            color: "#92400e",
                            fontSize: 12,
                          }}
                        >
                          <Lock size={14} style={{ display: "inline", marginRight: 6 }} />
                          Puedes ver la publicación, pero para comprar o enviar una oferta tu
                          cuenta debe iniciar sesión y estar aprobada por el administrador.
                        </div>
                      )}

                      <form
                        onSubmit={handleSendBestOffer}
                        className="sl-panel sl-stack"
                        style={{ gap: 8, background: "var(--surface-soft)" }}
                      >
                        <strong style={{ fontSize: 13 }}>Mejor oferta al vendedor</strong>
                        <div className="sl-grid-2" style={{ gap: 8 }}>
                          <input
                            type="number"
                            step="any"
                            value={offerAmountInput}
                            onChange={(e) => setOfferAmountInput(e.target.value)}
                            placeholder={`Tu oferta (${country.currency})`}
                            className="sl-input"
                          />
                          <input
                            type="number"
                            min="1"
                            value={offerQtyInput}
                            onChange={(e) => setOfferQtyInput(e.target.value)}
                            placeholder="Cantidad"
                            className="sl-input"
                          />
                        </div>
                        <input
                          type="text"
                          value={offerMsgInput}
                          onChange={(e) => setOfferMsgInput(e.target.value)}
                          placeholder="Mensaje opcional para el vendedor..."
                          className="sl-input"
                        />
                        <button type="submit" className="sl-btn sl-btn-dark">
                          Enviar oferta y notificar al vendedor
                        </button>
                        {offerFeedback && (
                          <p className="sl-card-meta" style={{ color: "var(--brand)" }}>
                            {offerFeedback}
                          </p>
                        )}
                      </form>

                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => setView("live")}
                          className="sl-btn sl-btn-live"
                        >
                          Entrar a SubastaLatam Live
                        </button>
                        {isVehicleItemClient(selectedItem) && (
                          <button
                            type="button"
                            onClick={() => {
                              setPendingVehicleCheckoutItem({ item: selectedItem, customUsdTotal: null });
                              setShowVehicleImportModal(true);
                            }}
                            className="sl-btn sl-btn-light"
                            style={{
                              borderColor: vehicleImporterVerified?.consentHash ? "#10b981" : "#f59e0b",
                              color: vehicleImporterVerified?.consentHash ? "#065f46" : "#92400e",
                            }}
                          >
                            {vehicleImporterVerified?.consentHash
                              ? "Empresa importadora verificada"
                              : "Habilitar empresa importadora"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCheckoutForItem(selectedItem, null)}
                          className="sl-btn sl-btn-primary"
                        >
                          Comprar ya con PayPal ({country.currency})
                        </button>
                      </div>
                    </div>
                  </div>

                  <LegalTermsGate
                    countryCode={country.code}
                    role="BUYER"
                    operationType={checkoutOperationType}
                    planId={activePlanId}
                    categoryId={checkoutCategoryId}
                    grossAmountUsd={offerGrossUsd}
                    shippingUsd={shippingUsd}
                    accessState={accessState}
                    accepted={acceptedOfferLegal}
                    onAcceptedChange={setAcceptedOfferLegal}
                    onConsentRecorded={handleRecordLegalConsent}
                  />
                </>
              )}
            </div>
          )}

          {view === "offers" && (
            <div className="sl-grid-2" style={{ gap: 20 }}>
              <div className="sl-panel sl-stack" style={{ gap: 12 }}>
                <h1 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                  Ofertas recibidas y enviadas
                </h1>
                {offerFeedback && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 10,
                      background: "#eff6ff",
                      borderColor: "#bfdbfe",
                      fontSize: 12,
                    }}
                  >
                    {offerFeedback}
                  </div>
                )}
                {offersList.length === 0 ? (
                  <p className="sl-card-desc">
                    Aún no hay ofertas cargadas para {activeActorEmail}. Inicia sesión con
                    tu cuenta aprobada o envía una oferta desde un lote.
                  </p>
                ) : (
                  offersList.map((of) => (
                    <div
                      key={of.id}
                      style={{
                        padding: 12,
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
                        <strong>
                          #{of.id} · {of.listing_title || `Lote #${of.listing_id}`}
                        </strong>
                        <div className="sl-card-meta">
                          Monto:{" "}
                          <strong>
                            {of.currency_code} {of.offer_amount}
                          </strong>{" "}
                          · Cant: {of.quantity} · Estado:{" "}
                          <strong>{of.status}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenOfferTimeline(of.id)}
                        className="sl-btn sl-btn-light"
                      >
                        <History size={13} /> Bitácora
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="sl-panel sl-stack" style={{ gap: 12 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                    Bitácora de ofertas y contraofertas
                  </h2>
                  {activeOfferTimeline && (
                    <button
                      type="button"
                      disabled={aiLoadingTask === "OFFER_COUNTER"}
                      onClick={handleAiOfferCounter}
                      className="sl-btn sl-btn-light"
                    >
                      <Sparkles size={13} />
                      {aiLoadingTask === "OFFER_COUNTER"
                        ? "Analizando..."
                        : "Sugerir contraoferta IA"}
                    </button>
                  )}
                </div>

                {aiOfferResult && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 10,
                      background: "#eff6ff",
                      borderColor: "#bfdbfe",
                      fontSize: 12,
                    }}
                  >
                    {aiOfferResult.error || (
                      <>
                        <strong>IA ({aiOfferResult.source || "local"}):</strong>{" "}
                        {aiOfferResult.summary || aiOfferResult.note}
                        {aiOfferResult.negotiationTip && (
                          <div className="sl-card-meta" style={{ marginTop: 4 }}>
                            {aiOfferResult.negotiationTip}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {!activeOfferTimeline ? (
                  <p className="sl-card-desc">
                    Selecciona una oferta para ver su historial y contraofertar.
                  </p>
                ) : (
                  <>
                    <div
                      className="sl-panel"
                      style={{
                        padding: 10,
                        background: "var(--surface-soft)",
                        fontSize: 12,
                      }}
                    >
                      Oferta #{activeOfferTimeline.offer.id} · Estado:{" "}
                      <strong>{activeOfferTimeline.offer.status}</strong> · Monto actual:{" "}
                      <strong>
                        {activeOfferTimeline.offer.currency_code}{" "}
                        {activeOfferTimeline.offer.offer_amount}
                      </strong>
                    </div>

                    <div className="sl-stack" style={{ gap: 8 }}>
                      {(activeOfferTimeline.timeline || []).map((ev) => (
                        <div
                          key={ev.id}
                          style={{
                            padding: 10,
                            borderRadius: 10,
                            border: "1px solid var(--line)",
                            fontSize: 12,
                          }}
                        >
                          <strong>{ev.action_type}</strong> ({ev.actor_role}) —{" "}
                          {ev.amount
                            ? `${activeOfferTimeline.offer.currency_code} ${ev.amount}`
                            : ""}
                          {ev.note ? ` · "${ev.note}"` : ""}
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={handleSendCounterOffer}
                      className="sl-stack"
                      style={{ gap: 8 }}
                    >
                      <div className="sl-grid-2" style={{ gap: 8 }}>
                        <input
                          type="number"
                          step="any"
                          value={counterAmountInput}
                          onChange={(e) => setCounterAmountInput(e.target.value)}
                          placeholder="Monto contraoferta"
                          className="sl-input"
                        />
                        <input
                          type="text"
                          value={counterNoteInput}
                          onChange={(e) => setCounterNoteInput(e.target.value)}
                          placeholder="Nota de contraoferta"
                          className="sl-input"
                        />
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button type="submit" className="sl-btn sl-btn-dark">
                          Enviar contraoferta
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondOffer("ACCEPT")}
                          className="sl-btn sl-btn-primary"
                        >
                          Aceptar oferta
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondOffer("REJECT")}
                          className="sl-btn sl-btn-light"
                        >
                          Rechazar
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}

          {view === "purchases" && (
            <div className="sl-stack" style={{ gap: 16 }}>
              <BuyerPurchasesTracking currentUser={currentUser} />

              {ordersDualLeg.length > 0 && (
                <div className="sl-stack" style={{ gap: 12 }}>
                  <div
                    className="sl-panel"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <strong style={{ fontSize: 15 }}>
                      Seguimiento Dual-Leg (EE. UU. → Miami Hub → {country.code})
                    </strong>
                    {isAdminSession ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => setOrderRoleView("BUYER")}
                          className={`sl-btn ${
                            orderRoleView === "BUYER"
                              ? "sl-btn-primary"
                              : "sl-btn-light"
                          }`}
                        >
                          Vista Comprador
                        </button>
                        <button
                          type="button"
                          onClick={() => setOrderRoleView("SELLER")}
                          className={`sl-btn ${
                            orderRoleView === "SELLER"
                              ? "sl-btn-dark"
                              : "sl-btn-light"
                          }`}
                        >
                          Vista Vendedor
                        </button>
                      </div>
                    ) : (
                      <span className="sl-currency-pill">
                        {isSellerRole ? "Vista Vendedor" : "Vista Comprador"}
                      </span>
                    )}
                  </div>

                  {ordersDualLeg.map((order) => (
                    <SellerDispatchCard
                      key={order.id}
                      label={order}
                      token={getAuthToken()}
                      apiBase={API_URL}
                      isSellerView={orderRoleView === "SELLER"}
                      onUpdated={(updatedLabel) => {
                        if (updatedLabel?.id) {
                          setOrdersDualLeg((prev) =>
                            prev.map((o) => (o.id === updatedLabel.id ? { ...o, ...updatedLabel } : o))
                          );
                        }
                        handleRefreshOrderTracking(updatedLabel || order);
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {((isBuyerOnly &&
            ["admin", "publish", "carriers", "subscriptions", "creators", "offers", "analytics"].includes(
              view
            )) ||
            (isSellerRole && ["admin", "carriers", "wallet"].includes(view)) ||
            (isCarrierRole &&
              !["carriers", "support", "auth", "marketplace"].includes(view))) && (
              <div className="sl-panel sl-stack" style={{ gap: 12 }}>
                <h1 className="sl-section-title">Acceso restringido a tu perfil</h1>
                <p className="sl-card-desc">
                  {isCarrierRole
                    ? "Tu perfil de transportista solo tiene acceso a Transporte y Cuadre, Soporte y Bitácoras, y Mi cuenta."
                    : isSellerRole
                    ? "Tu perfil de vendedor solo tiene acceso a Marketplace, Publicar, SubastaLatam Live, Mis ventas / Despacho, Ofertas, Analítica IA y Suscripciones."
                    : "Como comprador solo puedes navegar el Marketplace, buscar lotes, entrar a subastas Live (estando registrado), consultar Mis compras y tracking, Billetera Live y Mi cuenta."}
                </p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setView(isCarrierRole ? "carriers" : "marketplace")}
                    className="sl-btn sl-btn-primary"
                  >
                    {isCarrierRole ? "Ir a Transporte y Cuadre" : "Ir al Marketplace"}
                  </button>
                  {isBuyerOnly && (
                    <button
                      type="button"
                      onClick={() => setView("purchases")}
                      className="sl-btn sl-btn-light"
                    >
                      Mis compras y tracking
                    </button>
                  )}
                </div>
              </div>
            )}

          {view === "live" && !isUserRegistered && (
            <div className="sl-panel sl-stack" style={{ gap: 12 }}>
              <h1 className="sl-section-title">Registro requerido para entrar a Subastas Live</h1>
              <p className="sl-card-desc">
                Debes iniciar sesión o crear tu cuenta de comprador para entrar a las salas
                en vivo, pujar y comprar.
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setView("auth")}
                  className="sl-btn sl-btn-primary"
                >
                  Iniciar sesión / Registrarse
                </button>
                <button
                  type="button"
                  onClick={() => setView("marketplace")}
                  className="sl-btn sl-btn-light"
                >
                  Seguir explorando Marketplace
                </button>
              </div>
            </div>
          )}

          {view === "live" && (!isBuyerOnly || isUserRegistered) && (
            <div className="sl-stack" style={{ gap: 18 }}>
              <section className="sl-panel sl-stack" style={{ gap: 14, padding: 18 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                  }}
                >
                  <div>
                    <p className="sl-card-cat" style={{ color: "#e11d48" }}>
                      Subastas en vivo · {country.flag} {country.name}
                    </p>
                    <h1 className="sl-section-title" style={{ margin: 0 }}>
                      Salas Live en curso
                    </h1>
                    <p className="sl-section-sub" style={{ margin: "2px 0 0" }}>
                      Pasa el cursor sobre una portada para activar la vista previa en vivo,
                      revisa los espectadores conectados y entra a la sala.
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {["Todos", ...CATEGORIES.filter((c) => c !== "Todos").slice(0, 5)].map(
                      (cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setLiveLobbyCategory(cat)}
                          className={`sl-cat-btn ${
                            liveLobbyCategory === cat ? "is-active" : ""
                          }`}
                        >
                          {cat}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {liveLobbyItems.length === 0 ? (
                  <p className="sl-card-desc">
                    No hay salas Live activas en esta categoría en este momento.
                  </p>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                      gap: 14,
                    }}
                  >
                    {liveLobbyItems.map((item) => {
                      const isSelected = selectedItem?.id === item.id;
                      const isHovered = hoveredLiveItemId === item.id;
                      const viewers = getLiveViewerCount(item, liveViewerCounts);
                      const bidUsd = activeBidByItem[item.id] || item.basePriceUsd || 0;

                      return (
                        <article
                          key={item.id}
                          onMouseEnter={() => {
                            setHoveredLiveItemId(item.id);
                            setLiveViewerCounts((prev) => {
                              const k = String(item.dbId || item.id);
                              if (prev[k] != null) return prev;
                              return { ...prev, [k]: viewers + 1 };
                            });
                          }}
                          onMouseLeave={() =>
                            setHoveredLiveItemId((prev) =>
                              prev === item.id ? null : prev
                            )
                          }
                          onClick={() => setSelectedItemId(item.id)}
                          className="sl-card"
                          style={{
                            cursor: "pointer",
                            borderColor: isSelected ? "#2563eb" : "var(--line)",
                            boxShadow: isSelected
                              ? "0 0 0 2px rgba(37,99,235,0.18)"
                              : undefined,
                            transition: "transform 160ms ease, box-shadow 160ms ease",
                            transform: isHovered ? "translateY(-3px)" : "none",
                          }}
                        >
                          <div
                            className="sl-card-media"
                            style={{ position: "relative", height: 220 }}
                          >
                            <img
                              src={item.image}
                              alt={item.title}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                transform: isHovered ? "scale(1.06)" : "scale(1)",
                                transition: "transform 280ms ease",
                              }}
                            />

                            {/* Badge LIVE + espectadores conectados estilo eBay Live */}
                            <div
                              style={{
                                position: "absolute",
                                top: 10,
                                left: 10,
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <span className="sl-badge sl-badge-live">● LIVE</span>
                              <span
                                className="sl-badge"
                                style={{
                                  background: "rgba(15,23,42,0.78)",
                                  color: "#ffffff",
                                }}
                              >
                                {viewers} viendo
                              </span>
                            </div>

                            {/* Overlay de previsualización al colocar el mouse */}
                            {isHovered && (
                              <div
                                style={{
                                  position: "absolute",
                                  inset: 0,
                                  background:
                                    "linear-gradient(180deg, rgba(15,23,42,0.15) 0%, rgba(15,23,42,0.88) 100%)",
                                  color: "#ffffff",
                                  padding: 12,
                                  display: "flex",
                                  flexDirection: "column",
                                  justifyContent: "space-between",
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    fontSize: 11,
                                    fontWeight: 700,
                                  }}
                                >
                                  <span>VISTA PREVIA ACTIVA</span>
                                  <span>{item.timeLeft || "En vivo"}</span>
                                </div>
                                <div style={{ fontSize: 12 }}>
                                  <div style={{ opacity: 0.85 }}>Puja actual</div>
                                  <div style={{ fontSize: 16, fontWeight: 900 }}>
                                    {formatCountryMoney(bidUsd, country)}
                                  </div>
                                  <div style={{ marginTop: 8, fontSize: 11.5 }}>
                                    {isAdminSession
                                      ? "Admin · Acceso total"
                                      : accessState.account_status === "APPROVED" &&
                                        hasPaymentMethod
                                      ? "Listo para pujar"
                                      : "Requiere registro aprobado + tarjeta/pago para pujar"}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="sl-card-body" style={{ padding: 12 }}>
                            <p className="sl-card-cat" style={{ margin: 0 }}>
                              {item.category} · {item.brand}
                            </p>
                            <h3
                              className="sl-card-title"
                              style={{
                                margin: "4px 0",
                                fontSize: 14,
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {item.title}
                            </h3>
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                fontSize: 12,
                                marginTop: 6,
                              }}
                            >
                              <strong>{formatCountryMoney(bidUsd, country)}</strong>
                              <button
                                type="button"
                                className="sl-btn sl-btn-live"
                                style={{ padding: "5px 10px", fontSize: 11.5 }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedItemId(item.id);
                                }}
                              >
                                {isSelected ? "En sala" : "Entrar"}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

            <SubastaLatamLiveStage
              country={country}
              listings={listings}
              selectedItem={selectedItem}
              onSelectItem={(id) => setSelectedItemId(id)}
              activeBidByItem={activeBidByItem}
              onQuickBidUsd={(item, nextUsd) => handleLiveBidUsd(item, nextUsd)}
              onMaxBidUsd={(item, usdVal, localVal) =>
                handleLiveBidUsd(item, usdVal, localVal)
              }
              onSettleWinner={handleSettleLiveWinnerFromStage}
              onCheckoutRetry={(item, usd) => handleLiveWinnerPaymentFallback(item, usd, "PAYPAL")}
              currentUser={currentUser}
              captionsEnabled={captionsEnabled}
              onToggleCaptions={() => setCaptionsEnabled((v) => !v)}
              chatMessages={liveChatMessages}
              onSendChat={handleSendLiveChatText}
              proofStatusText={proofStatusText}
              apiUrl={API_URL}
              onOpenAnalytics={() => setView("analytics")}
              hasPaymentMethod={hasPaymentMethod}
              onRequirePaymentMethod={() => {
                setAuthMessage("");
                const isApproved =
                  isAdminSession ||
                  (accessState.can_enter_platform &&
                    accessState.can_buy &&
                    accessState.account_status === "APPROVED" &&
                    !accessState.security_hold);
                setAuthError(
                  !isApproved
                    ? "Tu registro oficial debe estar aprobado por el administrador antes de pujar en Subastas Live."
                    : "Debes registrar una tarjeta tokenizada o método de pago activo antes de pujar o comprar en Subastas Live."
                );
                setView("auth");
              }}
            />
            </div>
          )}

          {view === "analytics" && (
            <AiAnalyticsPanel
              country={country}
              listings={listings}
              activeBidByItem={activeBidByItem}
              watchlist={watchlist}
              offers={offersList}
              logs={logs}
              currentUser={currentUser}
              accessState={accessState}
              apiUrl={API_URL}
              onOpenLive={(itemId) => {
                if (itemId) setSelectedItemId(itemId);
                setView("live");
              }}
              onOpenPublish={() => {
                setPublishError("");
                setPublishSuccess("");
                setView("publish");
              }}
              onSelectItem={(itemId) => {
                if (itemId) setSelectedItemId(itemId);
                setView("item");
              }}
            />
          )}

          {view === "high_value" && (
            <HighValueLiveStage
              country={country}
              listings={listings.filter((item) =>
                /veh[ií]culo|auto|moto|casa|inmueble|propiedad|playa/i.test(
                  `${item.category || ""} ${item.title || ""}`
                )
              )}
              currentUser={currentUser}
              apiUrl={API_URL}
              onLogEvent={addLog}
            />
          )}

          {view === "rentals" && (
            <RentalAndRealEstate
              country={country}
              listings={listings}
              onPayPalReserve={(unit, totalUsd) => openCheckoutForItem(unit, totalUsd)}
              onLogEvent={addLog}
              accessState={accessState}
            />
          )}

          {view === "publish" && (
            <div className="sl-stack" style={{ maxWidth: 760, margin: "0 auto" }}>
              <form onSubmit={handlePublishListing} className="sl-panel sl-stack">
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
                    <p className="sl-card-cat" style={{ color: "var(--accent)" }}>
                      Alta y Validación · {country.flag} {country.name} (
                      {country.currency})
                    </p>
                    <h1 className="sl-section-title">
                      Agregar publicación (Subasta, Live, Venta directa, Mejor oferta o
                      Alquiler)
                    </h1>
                  </div>
                  <button
                    type="button"
                    disabled={aiLoadingTask === "LISTING_DRAFT"}
                    onClick={handleAiListingDraft}
                    className="sl-btn sl-btn-light"
                  >
                    <Sparkles size={14} />
                    {aiLoadingTask === "LISTING_DRAFT"
                      ? "Redactando..."
                      : "Asistir borrador IA"}
                  </button>
                </div>

                {aiDraftResult && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 12,
                      background: "#eff6ff",
                      borderColor: "#bfdbfe",
                      fontSize: 12,
                    }}
                  >
                    {aiDraftResult.error || (
                      <>
                        <strong>IA ({aiDraftResult.source || "local"}):</strong>{" "}
                        {aiDraftResult.shippingTip || aiDraftResult.note}
                      </>
                    )}
                  </div>
                )}

                {publishError && (
                  <div
                    className="sl-panel"
                    style={{
                      background: "#fff1f2",
                      borderColor: "#fecdd3",
                      color: "#9f1239",
                      fontSize: 12.5,
                    }}
                  >
                    {publishError}
                  </div>
                )}

                {publishSuccess && (
                  <div
                    className="sl-panel"
                    style={{
                      background: "#ecfdf5",
                      borderColor: "#a7f3d0",
                      color: "#065f46",
                      fontSize: 12.5,
                    }}
                  >
                    <CheckCircle2 size={15} /> {publishSuccess}
                  </div>
                )}

                {/* Subida real de foto del producto a Wasabi S3 */}
                <div
                  className="sl-panel sl-stack"
                  style={{
                    gap: 10,
                    padding: 14,
                    background: "var(--surface-soft)",
                    borderStyle: "dashed",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <ImageIcon size={16} color="#1d4ed8" />
                      <strong style={{ fontSize: 13 }}>
                        Foto real del producto (JPG, PNG o WEBP · máx. 10 MB)
                      </strong>
                    </div>
                    <label
                      className="sl-btn sl-btn-light"
                      style={{ cursor: isUploadingImage ? "wait" : "pointer" }}
                    >
                      <Upload size={14} />
                      <span>
                        {isUploadingImage
                          ? "Subiendo a Wasabi..."
                          : uploadedImageUrl
                          ? "Cambiar foto"
                          : "Subir foto"}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleUploadListingImage}
                        disabled={isUploadingImage}
                        style={{ display: "none" }}
                      />
                    </label>
                  </div>

                  {imageUploadError && (
                    <div style={{ fontSize: 12, color: "#9f1239", fontWeight: 600 }}>
                      {imageUploadError}
                    </div>
                  )}

                  {uploadedImageUrl && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <img
                        src={resolveListingImageUrl(uploadedImageUrl, newCategory)}
                        alt="Vista previa del producto"
                        style={{
                          width: 96,
                          height: 72,
                          objectFit: "cover",
                          borderRadius: 10,
                          border: "1px solid var(--line)",
                        }}
                      />
                      <div style={{ fontSize: 12, flex: 1, minWidth: 160 }}>
                        <div style={{ color: "#065f46", fontWeight: 700 }}>
                          <CheckCircle2
                            size={13}
                            style={{ display: "inline", marginRight: 4 }}
                          />
                          Imagen lista en almacenamiento seguro
                        </div>
                        {uploadedImageSha && (
                          <div className="sl-card-meta">
                            SHA-256: <code>{uploadedImageSha.slice(0, 16)}...</code>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        style={{ padding: "6px 10px", fontSize: 12 }}
                        onClick={() => {
                          setUploadedImageUrl("");
                          setUploadedImageKey("");
                          setUploadedImageSha("");
                        }}
                      >
                        <X size={13} /> Quitar
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Título de la publicación *
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ej. Vehículo, prenda, casa de playa o servicio"
                    className="sl-input"
                  />
                </div>

                <div className="sl-grid-3" style={{ gap: 12 }}>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Categoría
                    </label>
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="sl-select"
                    >
                      {CATEGORIES.filter((c) => c !== "Todos").map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Modalidad
                    </label>
                    <select
                      value={newMode}
                      onChange={(e) => setNewMode(e.target.value)}
                      className="sl-select"
                    >
                      <option value="Subasta / Live">Subasta / Live</option>
                      <option value="Venta directa">Venta directa</option>
                      <option value="Mejor oferta">Mejor oferta</option>
                      <option value="Compra directa y Mejor oferta">
                        Compra directa y Mejor oferta
                      </option>
                      <option value="Alquiler">Alquiler</option>
                    </select>
                  </div>

                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Condición
                    </label>
                    <input
                      type="text"
                      value={newCondition}
                      onChange={(e) => setNewCondition(e.target.value)}
                      className="sl-input"
                    />
                  </div>
                </div>

                <div className="sl-grid-2" style={{ gap: 12 }}>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Marca o vendedor *
                    </label>
                    <input
                      type="text"
                      value={newBrand}
                      onChange={(e) => setNewBrand(e.target.value)}
                      placeholder="Marca o tienda"
                      className="sl-input"
                    />
                  </div>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Especificaciones
                    </label>
                    <input
                      type="text"
                      value={newSpec}
                      onChange={(e) => setNewSpec(e.target.value)}
                      placeholder="Detalles, talla, año, habitaciones..."
                      className="sl-input"
                    />
                  </div>
                </div>

                <div className="sl-grid-2" style={{ gap: 12 }}>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Precio / tarifa ({country.currency}) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={newPriceLocal}
                      onChange={(e) => setNewPriceLocal(e.target.value)}
                      placeholder={`Monto en ${country.symbol}`}
                      className="sl-input"
                    />
                  </div>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Oferta mínima ({country.currency}, opcional)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={newMinOfferLocal}
                      onChange={(e) => setNewMinOfferLocal(e.target.value)}
                      placeholder="Mínimo aceptado en Mejor oferta"
                      className="sl-input"
                    />
                  </div>
                </div>

                <div className="sl-grid-2" style={{ gap: 12 }}>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Envío ({country.currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={newShippingLocal}
                      onChange={(e) => setNewShippingLocal(e.target.value)}
                      className="sl-input"
                    />
                  </div>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Correo PayPal *
                    </label>
                    <input
                      type="email"
                      value={newPaypalAccount}
                      onChange={(e) => setNewPaypalAccount(e.target.value)}
                      placeholder={country.paypalAccount}
                      className="sl-input"
                    />
                  </div>
                </div>

                <LegalTermsGate
                  countryCode={country.code}
                  role="SELLER"
                  operationType={publishOperationType}
                  planId={activePlanId}
                  categoryId={publishCategoryId}
                  grossAmountUsd={publishGrossUsd}
                  shippingUsd={publishShippingUsd}
                  accessState={accessState}
                  accepted={acceptedPublishLegal}
                  onAcceptedChange={setAcceptedPublishLegal}
                  onConsentRecorded={handleRecordLegalConsent}
                />

                <button
                  type="submit"
                  disabled={isPublishing || isUploadingImage}
                  className="sl-btn sl-btn-accent"
                >
                  {isPublishing
                    ? "Publicando en PostgreSQL..."
                    : `Validar y publicar en ${country.name}`}
                </button>
              </form>

              <AiSellerAdminStudio
                mode="SELLER"
                country={country}
                apiUrl={API_URL}
                currentUser={currentUser}
                draftContext={{
                  title: newTitle,
                  category: newCategory,
                  condition: newCondition,
                  spec: newSpec,
                  price: Number(newPriceLocal) || 0,
                  priceLocal: newPriceLocal,
                }}
                onApplyDraft={(draft) => {
                  if (draft.suggestedTitle && !newTitle.trim()) {
                    setNewTitle(draft.suggestedTitle);
                  }
                  if (draft.suggestedSpec && !newSpec.trim()) {
                    setNewSpec(draft.suggestedSpec);
                  }
                  if (draft.suggestedMinOffer && !newMinOfferLocal) {
                    setNewMinOfferLocal(String(draft.suggestedMinOffer));
                  }
                }}
                onPostLiveReply={(reply) =>
                  handleSendLiveChatText({
                    user: getUserDisplayName(currentUser) || "Anfitrión IA",
                    role: "HOST",
                    isQuestion: false,
                    text: reply,
                  })
                }
              />
            </div>
          )}

          {view === "auth" && (
            <div className="sl-stack" style={{ maxWidth: 980, margin: "0 auto", gap: 20 }}>
              {authError && (
                <div
                  className="sl-panel"
                  style={{
                    padding: 12,
                    background: "#fff1f2",
                    borderColor: "#fecdd3",
                    color: "#9f1239",
                    fontSize: 12.5,
                  }}
                >
                  {authError}
                </div>
              )}

              {authMessage && (
                <div
                  className="sl-panel"
                  style={{
                    padding: 12,
                    background: "#ecfdf5",
                    borderColor: "#a7f3d0",
                    color: "#065f46",
                    fontSize: 12.5,
                  }}
                >
                  <CheckCircle2 size={14} style={{ display: "inline", marginRight: 6 }} />
                  {authMessage}
                </div>
              )}

              <div className="sl-grid-2" style={{ gap: 20 }}>
                <div className="sl-panel sl-stack" style={{ gap: 14, height: "fit-content" }}>
                  <div>
                    <p className="sl-card-cat" style={{ color: "var(--brand)" }}>
                      Sesión verificada con JWT · {country.flag} {country.name}
                    </p>
                    <h1 style={{ margin: "4px 0 0", fontSize: 18, fontWeight: 900 }}>
                      Iniciar sesión con tu cuenta
                    </h1>
                  </div>

                  {!currentUser ? (
                    <div className="sl-stack" style={{ gap: 12 }}>
                      <form onSubmit={handleLoginSubmit} className="sl-stack" style={{ gap: 10 }}>
                        <input
                          type="email"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="Correo electrónico *"
                          autoComplete="email"
                          className="sl-input"
                        />
                        <input
                          type="password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Contraseña *"
                          autoComplete="current-password"
                          className="sl-input"
                        />
                        <button
                          type="submit"
                          disabled={isLoggingIn}
                          className="sl-btn sl-btn-primary"
                        >
                          <LogIn size={14} />
                          {isLoggingIn ? "Verificando..." : "Iniciar sesión"}
                        </button>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setShowForgotPassword((v) => !v)}
                            style={{
                              border: "none",
                              background: "transparent",
                              color: "var(--brand)",
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: "pointer",
                              padding: 0,
                              textDecoration: "underline",
                            }}
                          >
                            {showForgotPassword
                              ? "Ocultar recuperación"
                              : "¿Olvidaste tu contraseña?"}
                          </button>
                          <span className="sl-card-meta" style={{ margin: 0 }}>
                            Cifrado <code>scrypt</code> + <code>JWT</code>
                          </span>
                        </div>
                      </form>

                      {showForgotPassword && (
                        <SecurityAccountPanel
                          mode="forgot"
                          apiUrl={API_URL}
                          defaultEmail={loginEmail}
                          onClose={() => setShowForgotPassword(false)}
                          onPasswordResetSuccess={(resetEmail) => {
                            setLoginEmail(resetEmail);
                            setShowForgotPassword(false);
                            setAuthMessage(
                              "Contraseña restablecida con éxito. Ya puedes iniciar sesión."
                            );
                          }}
                        />
                      )}
                    </div>
                  ) : (
                    <div className="sl-stack" style={{ gap: 10 }}>
                      <div
                        className="sl-panel"
                        style={{ padding: 12, background: "#f8fafc", fontSize: 12.5 }}
                      >
                        <div>
                          <strong>Cuenta activa:</strong> {getUserDisplayName(currentUser)} (
                          {currentUser.email})
                        </div>
                        <div className="sl-card-meta" style={{ marginTop: 4 }}>
                          Rol:{" "}
                          <strong>
                            {currentUser.role_type || currentUser.role || "BUYER"}
                          </strong>{" "}
                          · Estado: <strong>{accessState.account_status}</strong> · Puede
                          comprar: <strong>{accessState.can_buy ? "Sí" : "No"}</strong>
                        </div>
                      </div>

                      <SecurityAccountPanel
                        mode="verify-email"
                        apiUrl={API_URL}
                        currentUser={currentUser}
                        onEmailVerified={() => refreshUserAccess()}
                      />

                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => refreshUserAccess()}
                          className="sl-btn sl-btn-light"
                        >
                          Actualizar permisos
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLogout()}
                          className="sl-btn sl-btn-dark"
                        >
                          <LogOut size={14} />
                          Cerrar sesión
                        </button>
                      </div>

                      <form
                        onSubmit={handleChangePasswordSubmit}
                        className="sl-stack"
                        style={{
                          gap: 8,
                          paddingTop: 10,
                          borderTop: "1px solid var(--line)",
                        }}
                      >
                        <strong
                          style={{
                            fontSize: 13,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <KeyRound size={14} /> Cambiar contraseña
                        </strong>
                        <input
                          type="password"
                          value={currentPasswordInput}
                          onChange={(e) => setCurrentPasswordInput(e.target.value)}
                          placeholder="Contraseña actual *"
                          autoComplete="current-password"
                          className="sl-input"
                        />
                        <input
                          type="password"
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          placeholder="Nueva contraseña (mín. 8 caracteres) *"
                          autoComplete="new-password"
                          className="sl-input"
                        />
                        <input
                          type="password"
                          value={confirmNewPasswordInput}
                          onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                          placeholder="Confirmar nueva contraseña *"
                          autoComplete="new-password"
                          className="sl-input"
                        />
                        <button
                          type="submit"
                          disabled={isChangingPassword}
                          className="sl-btn sl-btn-light"
                        >
                          {isChangingPassword ? "Guardando..." : "Actualizar contraseña"}
                        </button>
                      </form>
                    </div>
                  )}

                  <div
                    className="sl-stack"
                    style={{
                      gap: 10,
                      paddingTop: 10,
                      borderTop: "1px solid var(--line)",
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>
                      Método de pago guardado para cobro automático en Live
                    </strong>
                    {hasPaymentMethod && paymentMethods.length > 0 && (
                      <div
                        className="sl-panel"
                        style={{
                          padding: 10,
                          background: "#ecfdf5",
                          borderColor: "#86efac",
                          color: "#065f46",
                          fontSize: 12,
                        }}
                      >
                        <CheckCircle2
                          size={14}
                          style={{ display: "inline", marginRight: 6 }}
                        />
                        Activo:{" "}
                        <strong>
                          {paymentMethods[0].label || paymentMethods[0].provider}
                        </strong>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={isConnectingPayPal || !currentUser}
                      onClick={handleConnectPayPalAutomatic}
                      className="sl-btn sl-btn-primary"
                    >
                      <Wallet size={15} />
                      {isConnectingPayPal
                        ? "Conectando con PayPal..."
                        : hasPaymentMethod
                        ? "Cambiar / Reconectar PayPal"
                        : "Conectar con PayPal"}
                    </button>
                    <span className="sl-card-meta" style={{ fontSize: 11.5 }}>
                      Te redirigirá a la ventana oficial de PayPal para iniciar sesión y
                      autorizar pagos sin copiar ningún código.
                    </span>

                    <button
                      type="button"
                      disabled={!currentUser}
                      onClick={() => setShowCardVaultForm((v) => !v)}
                      className="sl-btn sl-btn-light"
                    >
                      <Wallet size={15} />
                      {showCardVaultForm
                        ? "Ocultar vinculación de tarjeta tokenizada"
                        : "Vincular tarjeta débito/crédito (tokenizada)"}
                    </button>

                    {showCardVaultForm && (
                      <form
                        onSubmit={handleSaveTokenizedCard}
                        className="sl-panel sl-stack"
                        style={{ gap: 8, padding: 12, background: "var(--surface-soft)" }}
                      >
                        <strong style={{ fontSize: 12.5 }}>
                          Tokenización de tarjeta (sin guardar PAN ni CVV)
                        </strong>
                        <div className="sl-grid-2" style={{ gap: 8 }}>
                          <select
                            value={cardBrandInput}
                            onChange={(e) => setCardBrandInput(e.target.value)}
                            className="sl-select"
                          >
                            <option value="VISA">Visa</option>
                            <option value="MASTERCARD">Mastercard</option>
                            <option value="AMEX">Amex</option>
                            <option value="CARD">Otra tarjeta</option>
                          </select>
                          <select
                            value={cardGatewayInput}
                            onChange={(e) => setCardGatewayInput(e.target.value)}
                            className="sl-select"
                          >
                            <option value="RECURRENTE_VAULT">Recurrente Vault</option>
                            <option value="STRIPE_PM">Stripe PaymentMethod</option>
                            <option value="PAYPAL_CARD_VAULT">PayPal Card Vault</option>
                          </select>
                        </div>
                        <div className="sl-grid-3" style={{ gap: 8 }}>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={cardLast4Input}
                            onChange={(e) =>
                              setCardLast4Input(e.target.value.replace(/\D/g, "").slice(0, 4))
                            }
                            placeholder="Últimos 4 dígitos *"
                            className="sl-input"
                            required
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            value={cardExpMonthInput}
                            onChange={(e) =>
                              setCardExpMonthInput(e.target.value.replace(/\D/g, "").slice(0, 2))
                            }
                            placeholder="MM"
                            className="sl-input"
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={cardExpYearInput}
                            onChange={(e) =>
                              setCardExpYearInput(e.target.value.replace(/\D/g, "").slice(0, 4))
                            }
                            placeholder="AAAA"
                            className="sl-input"
                          />
                        </div>
                        <input
                          type="text"
                          value={cardVaultTokenInput}
                          onChange={(e) => setCardVaultTokenInput(e.target.value)}
                          placeholder="Token de bóveda / pasarela (tok_... / pm_...) *"
                          className="sl-input"
                          required
                        />
                        <button
                          type="submit"
                          disabled={isSavingCardVault}
                          className="sl-btn sl-btn-dark"
                        >
                          {isSavingCardVault
                            ? "Guardando token..."
                            : "Guardar tarjeta tokenizada para Live"}
                        </button>
                      </form>
                    )}
                  </div>
                </div>

                <form
                  onSubmit={handleRegisterSubmit}
                  className="sl-panel sl-stack"
                  style={{ gap: 12 }}
                >
                  <div>
                    <p className="sl-card-cat" style={{ color: "var(--accent)" }}>
                      Nueva cuenta · Validación antifraude por país
                    </p>
                    <h2 style={{ margin: "4px 0 0", fontSize: 18, fontWeight: 900 }}>
                      Crear cuenta en {country.flag} {country.name}
                    </h2>
                  </div>

                  {attribution?.referralCode && (
                    <div
                      className="sl-panel"
                      style={{
                        padding: "10px 12px",
                        background: "#eff6ff",
                        borderColor: "#93c5fd",
                        color: "#1e3a8a",
                        fontSize: 12.5,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <span>
                        <Sparkles size={13} style={{ display: "inline", marginRight: 5 }} />
                        Invitado por código de creador:{" "}
                        <strong>{attribution.referralCode}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
                          } catch {
                            // ignore
                          }
                          setAttribution(null);
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#1e3a8a",
                          cursor: "pointer",
                          fontSize: 11.5,
                          textDecoration: "underline",
                        }}
                      >
                        Quitar
                      </button>
                    </div>
                  )}

                  <select
                    value={regRoleType}
                    onChange={(e) => {
                      setRegRoleType(e.target.value);
                      setAcceptedRegLegal(false);
                    }}
                    className="sl-select"
                  >
                    <option value="BUYER">
                      Comprador (sin suscripción · registro y validación)
                    </option>
                    <option value="SELLER_BASIC">
                      Vendedor Básico (suscripción + admin)
                    </option>
                    <option value="SELLER_LIVE_PRO">
                      Subastador Live Pro (suscripción + admin)
                    </option>
                    <option value="LOGISTICS_PROVIDER">
                      Empresa de logística (suscripción + admin)
                    </option>
                  </select>
                  <input
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nombre completo o razón social *"
                    autoComplete="name"
                    className="sl-input"
                  />
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="Correo electrónico *"
                    autoComplete="email"
                    className="sl-input"
                  />
                  <div className="sl-grid-2" style={{ gap: 8 }}>
                    <input
                      type="password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Contraseña (mín. 8 caracteres) *"
                      autoComplete="new-password"
                      className="sl-input"
                    />
                    <input
                      type="password"
                      value={regPasswordConfirm}
                      onChange={(e) => setRegPasswordConfirm(e.target.value)}
                      placeholder="Confirmar contraseña *"
                      autoComplete="new-password"
                      className="sl-input"
                    />
                  </div>
                  <input
                    type="text"
                    value={regTaxId}
                    onChange={(e) => setRegTaxId(e.target.value)}
                    placeholder={`NIT / DPI / RUC / RFC / Identificación (${country.code}) *`}
                    className="sl-input"
                  />
                  <input
                    type="text"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="Teléfono de contacto"
                    className="sl-input"
                  />
                  <input
                    type="email"
                    value={regPaypal}
                    onChange={(e) => setRegPaypal(e.target.value)}
                    placeholder="Cuenta / correo PayPal"
                    className="sl-input"
                  />
                  <input
                    type="text"
                    value={regAddress}
                    onChange={(e) => setRegAddress(e.target.value)}
                    placeholder={`Dirección física verificable en ${country.name}`}
                    className="sl-input"
                  />

                  {/* Consentimiento de Privacidad First-Party y Marketing Opt-in (ARCO) */}
                  <div
                    className="sl-panel sl-stack"
                    style={{
                      padding: 10,
                      gap: 6,
                      background: "var(--surface-soft)",
                      fontSize: 12,
                    }}
                  >
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={regPrivacyOptIn}
                        onChange={(e) => setRegPrivacyOptIn(e.target.checked)}
                        style={{ marginTop: 2 }}
                      />
                      <span>
                        Autorizo analítica First-Party anonimizada para mejorar mis
                        recomendaciones de subastas (revocable en cualquier momento).
                      </span>
                    </label>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={regMarketingOptIn}
                        onChange={(e) => setRegMarketingOptIn(e.target.checked)}
                        style={{ marginTop: 2 }}
                      />
                      <span>
                        Quiero recibir alertas de Lives, lotes gancho y ofertas de mis
                        categorías favoritas (opcional).
                      </span>
                    </label>
                  </div>

                  <LegalTermsGate
                    countryCode={country.code}
                    role={mapRoleTypeToLegalRole(regRoleType)}
                    operationType="ACCOUNT_ONBOARDING"
                    planId={
                      regRoleType === "SELLER_BASIC" ||
                      regRoleType === "SELLER_LIVE_PRO"
                        ? regRoleType
                        : "CATALOG_FREE"
                    }
                    categoryId="LIVE_AUCTION"
                    grossAmountUsd={0}
                    shippingUsd={0}
                    accessState={currentUser ? accessState : null}
                    accepted={acceptedRegLegal}
                    onAcceptedChange={setAcceptedRegLegal}
                    onConsentRecorded={handleRecordLegalConsent}
                  />

                  <button
                    type="submit"
                    disabled={isRegistering}
                    className="sl-btn sl-btn-primary"
                  >
                    <UserPlus size={14} />
                    {isRegistering
                      ? "Creando cuenta segura..."
                      : "Crear cuenta y enviar a validación"}
                  </button>
                </form>
              </div>
            </div>
          )}

          {view === "carriers" && (
            <div className="sl-stack" style={{ gap: 20 }}>
              <CarrierRegistration
                country={country}
                carriers={carriers}
                selectedCarrierId={selectedCarrierId}
                onSelectCarrier={setSelectedCarrierId}
                onRegisterCarrier={(newCar) => setCarriers((prev) => [newCar, ...prev])}
                onLogEvent={addLog}
                apiUrl={API_URL}
                currentUser={currentUser}
                accessState={accessState}
              />
              {currentUser && (
                <CarrierSettlementConsole
                  mode="CARRIER"
                  apiUrl={API_URL}
                  token={getAuthToken()}
                  currentUser={currentUser}
                />
              )}
            </div>
          )}

          {view === "support" && (
            <SupportAndLogs
              country={country}
              logs={logs}
              onLogEvent={addLog}
              tickets={tickets}
              onCreateTicket={(newTck) => setTickets((prev) => [newTck, ...prev])}
              currentUser={currentUser}
            />
          )}

          {view === "admin" && !isBuyerOnly && (
            <div className="sl-stack">
              <div className="sl-panel sl-section-head" style={{ marginBottom: 0 }}>
                <div>
                  <p className="sl-card-cat">
                    Control Antifraude y Moderación · Admins: {ADMIN_EMAILS.join(" · ")}
                  </p>
                  <h1 className="sl-section-title">Módulo de Administración</h1>
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  <span className="sl-currency-pill">
                    Solicitudes: {applications.length}
                  </span>
                  <span className="sl-currency-pill">
                    Publicaciones: {listings.length}
                  </span>
                  <span className="sl-currency-pill">Couriers: {carriers.length}</span>
                </div>
              </div>

              {!isAdminSession && (
                <div
                  className="sl-panel"
                  style={{
                    padding: 14,
                    background: "#fffbeb",
                    borderColor: "#fcd34d",
                    color: "#92400e",
                    fontSize: 12.5,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    <Lock size={14} style={{ display: "inline", marginRight: 6 }} />
                    Inicia sesión con tu cuenta administradora (
                    <strong>{ADMIN_EMAILS.join(" o ")}</strong>) para consultar expedientes y
                    aprobar cuentas con JWT.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginEmail(DEFAULT_ADMIN_EMAIL);
                      setView("auth");
                    }}
                    className="sl-btn sl-btn-primary"
                  >
                    <LogIn size={14} />
                    Iniciar sesión como Admin
                  </button>
                </div>
              )}

              {isAdminSession && (
                <SecurityAccountPanel
                  mode="admin-security"
                  apiUrl={API_URL}
                  currentUser={currentUser}
                  isAdmin={isAdminSession}
                />
              )}

              {isAdminSession && (
                <form
                  onSubmit={handleSaveBillingSettings}
                  className="sl-panel sl-stack"
                  style={{ gap: 12 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div>
                      <p className="sl-card-cat" style={{ color: "var(--brand)" }}>
                        Modelo Híbrido de Facturación · Configurable en vivo
                      </p>
                      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                        Comisiones, % por facturación e impuesto local
                      </h2>
                      <p className="sl-card-meta" style={{ margin: "2px 0 0" }}>
                        LOCAL (GT→GT): el vendedor factura (FEL). US_TO_GT (vendedor US): SubastaLatam factura y cobra comisión + % facturación + impuesto.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={loadBillingSettings}
                      className="sl-btn sl-btn-light"
                    >
                      <RefreshCw size={13} /> Recargar
                    </button>
                  </div>

                  <div className="sl-grid-3" style={{ gap: 10 }}>
                    <div>
                      <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
                        Comisión Local GT (%)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={billingSettings.local_commission_pct}
                        onChange={(e) =>
                          setBillingSettings((prev) => ({
                            ...prev,
                            local_commission_pct: e.target.value,
                          }))
                        }
                        className="sl-input"
                      />
                    </div>
                    <div>
                      <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
                        Comisión Vendedor US (%)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={billingSettings.us_commission_pct}
                        onChange={(e) =>
                          setBillingSettings((prev) => ({
                            ...prev,
                            us_commission_pct: e.target.value,
                          }))
                        }
                        className="sl-input"
                      />
                    </div>
                    <div>
                      <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
                        Cargo por Facturación US (%)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={billingSettings.us_invoice_fee_pct}
                        onChange={(e) =>
                          setBillingSettings((prev) => ({
                            ...prev,
                            us_invoice_fee_pct: e.target.value,
                          }))
                        }
                        className="sl-input"
                      />
                    </div>
                  </div>

                  <div className="sl-grid-3" style={{ gap: 10, alignItems: "end" }}>
                    <div>
                      <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
                        Impuesto Local US (%)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={billingSettings.us_local_tax_pct}
                        onChange={(e) =>
                          setBillingSettings((prev) => ({
                            ...prev,
                            us_local_tax_pct: e.target.value,
                          }))
                        }
                        className="sl-input"
                      />
                    </div>
                    <div>
                      <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
                        Nombre del Impuesto
                      </label>
                      <input
                        type="text"
                        maxLength={20}
                        value={billingSettings.tax_name}
                        onChange={(e) =>
                          setBillingSettings((prev) => ({
                            ...prev,
                            tax_name: e.target.value,
                          }))
                        }
                        placeholder="IVA"
                        className="sl-input"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={billingSaving}
                      className="sl-btn sl-btn-primary"
                    >
                      {billingSaving ? "Guardando..." : "Guardar porcentajes"}
                    </button>
                  </div>

                  {billingFeedback && (
                    <div
                      className="sl-panel"
                      style={{
                        padding: 10,
                        background: billingFeedback.includes("correctamente") ? "#ecfdf5" : "#fff1f2",
                        borderColor: billingFeedback.includes("correctamente") ? "#86efac" : "#fecdd3",
                        color: billingFeedback.includes("correctamente") ? "#065f46" : "#9f1239",
                        fontSize: 12,
                      }}
                    >
                      {billingFeedback}
                    </div>
                  )}

                  <div
                    className="sl-panel sl-stack"
                    style={{ gap: 8, padding: 12, background: "var(--surface-soft)" }}
                  >
                    <strong style={{ fontSize: 12.5 }}>
                      Simulador rápido (POST /api/billing/preview)
                    </strong>
                    <div className="sl-grid-3" style={{ gap: 8 }}>
                      <input
                        type="number"
                        step="0.01"
                        value={billingPreviewInput.itemAmount}
                        onChange={(e) =>
                          setBillingPreviewInput((p) => ({ ...p, itemAmount: e.target.value }))
                        }
                        placeholder="Monto producto (USD)"
                        className="sl-input"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={billingPreviewInput.shippingAmount}
                        onChange={(e) =>
                          setBillingPreviewInput((p) => ({ ...p, shippingAmount: e.target.value }))
                        }
                        placeholder="Envío (USD)"
                        className="sl-input"
                      />
                      <select
                        value={billingPreviewInput.shippingMode}
                        onChange={(e) => {
                          const mode = e.target.value;
                          setBillingPreviewInput((p) => ({
                            ...p,
                            shippingMode: mode,
                            originCountryCode: mode === "US_TO_GT" ? "US" : "GT",
                          }));
                        }}
                        className="sl-select"
                      >
                        <option value="US_TO_GT">US_TO_GT (SubastaLatam factura)</option>
                        <option value="LOCAL">LOCAL GT→GT (Vendedor factura)</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handlePreviewBilling}
                      className="sl-btn sl-btn-light"
                      style={{ width: "fit-content" }}
                    >
                      Simular desglose
                    </button>
                    {billingPreviewResult && (
                      <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                        Modo: <strong>{billingPreviewResult.billing_mode}</strong> · Comisión:{" "}
                        <strong>${billingPreviewResult.commission_amount}</strong> ({billingPreviewResult.commission_pct}%) · Facturación:{" "}
                        <strong>${billingPreviewResult.invoice_fee_amount}</strong> ({billingPreviewResult.invoice_fee_pct}%) · {billingPreviewResult.tax_name}:{" "}
                        <strong>${billingPreviewResult.local_tax_amount}</strong> ({billingPreviewResult.local_tax_pct}%) · Neto vendedor:{" "}
                        <strong>${billingPreviewResult.seller_net_amount}</strong> · Total comprador:{" "}
                        <strong>${billingPreviewResult.buyer_total_amount}</strong>
                      </div>
                    )}
                  </div>
                </form>
              )}

              {isAdminSession && (
                <AdminAnalyticsConsole apiUrl={API_URL} token={getAuthToken()} />
              )}

              <AiSellerAdminStudio
                mode="ADMIN"
                country={country}
                apiUrl={API_URL}
                currentUser={currentUser}
                adminContext={{
                  applicationsCount: applications.length,
                  listingsCount: listings.length,
                  carriersCount: carriers.length,
                  recentLogs: logs.slice(0, 8),
                }}
              />

              <AdminLocalPaymentsConsole apiUrl={API_URL} isAdmin={isAdminSession} />

              <AdminTrackingConsole currentUser={currentUser} />

              {isAdminSession && (
                <CarrierSettlementConsole
                  mode="ADMIN"
                  apiUrl={API_URL}
                  token={getAuthToken()}
                  currentUser={currentUser}
                />
              )}

              <div className="sl-panel">
                <AdminVehicleExpedientsPanel apiUrl={API_URL} />
              </div>

              {adminFeedback && (
                <div
                  className="sl-panel"
                  style={{
                    padding: 12,
                    background: "#eff6ff",
                    borderColor: "#bfdbfe",
                    fontSize: 12.5,
                  }}
                >
                  {adminFeedback}
                </div>
              )}

              <div className="sl-panel sl-stack" style={{ gap: 10 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                    Expedientes de registro por país y antifraude
                  </h2>
                  <button
                    type="button"
                    onClick={() => loadAdminApplications()}
                    className="sl-btn sl-btn-light"
                  >
                    Recargar expedientes
                  </button>
                </div>

                {applications.length === 0 ? (
                  <p className="sl-card-desc">
                    No hay solicitudes cargadas todavía (inicia sesión con{" "}
                    <strong>{ADMIN_EMAILS.join(" o ")}</strong> y pulsa{" "}
                    <strong>Recargar expedientes</strong>).
                  </p>
                ) : (
                  applications.map((app) => {
                    const fraudAi = aiFraudByApp[app.id];
                    return (
                      <div
                        key={app.id}
                        className="sl-stack"
                        style={{
                          padding: 12,
                          borderRadius: 12,
                          border: "1px solid var(--line)",
                          background: "var(--surface-soft)",
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <div>
                            <strong>
                              #{app.id} · {app.full_name_or_business} ({app.email})
                            </strong>
                            <div className="sl-card-meta">
                              Rol: <strong>{app.role_type}</strong> · País declarado:{" "}
                              <strong>{app.declared_country_code}</strong> · Detectado:{" "}
                              <strong>{app.detected_country_code || "N/D"}</strong> · ID:{" "}
                              <strong>{app.tax_or_national_id}</strong> · Riesgo:{" "}
                              <strong>{app.fraud_risk_score}</strong> · Estado:{" "}
                              <strong>{app.admin_review_status}</strong>
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              disabled={aiLoadingTask === "FRAUD_REVIEW"}
                              onClick={() => handleAiFraudReview(app)}
                              className="sl-btn sl-btn-light"
                            >
                              <Sparkles size={13} />
                              Resumen IA
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdminDecision(app.id, "APPROVED")}
                              className="sl-btn sl-btn-primary"
                            >
                              Aprobar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdminDecision(app.id, "REJECTED")}
                              className="sl-btn sl-btn-dark"
                            >
                              Rechazar
                            </button>
                          </div>
                        </div>

                        {fraudAi && (
                          <div
                            className="sl-panel"
                            style={{
                              padding: 10,
                              background: "#eff6ff",
                              borderColor: "#bfdbfe",
                              fontSize: 12,
                            }}
                          >
                            {fraudAi.error || (
                              <>
                                <strong>
                                  Riesgo {fraudAi.riskLevel || "N/D"} (solo apoyo, sin
                                  autoaprobación):
                                </strong>{" "}
                                {fraudAi.summary || fraudAi.note}
                              </>
                            )}
                          </div>
                        )}

                        <div className="sl-grid-2" style={{ gap: 8 }}>
                          <input
                            type="text"
                            value={adminNotesByApp[app.id] || ""}
                            onChange={(e) =>
                              setAdminNotesByApp((prev) => ({
                                ...prev,
                                [app.id]: e.target.value,
                              }))
                            }
                            placeholder="Observaciones del administrador..."
                            className="sl-input"
                          />
                          <label
                            style={{ display: "flex", alignItems: "center", gap: 6 }}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(forceOverrideByApp[app.id])}
                              onChange={(e) =>
                                setForceOverrideByApp((prev) => ({
                                  ...prev,
                                  [app.id]: e.target.checked,
                                }))
                              }
                            />
                            <span>Autorizar diferencia de país bajo excepción</span>
                          </label>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="sl-grid-2">
                <div className="sl-panel sl-stack" style={{ gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                    Moderación de lotes, alquileres y servicios
                  </h2>
                  {listings.length === 0 ? (
                    <p className="sl-card-desc">
                      Aún no hay publicaciones registradas en el catálogo.
                    </p>
                  ) : (
                    listings.map((item) => (
                      <div
                        key={item.id}
                        style={{
                          padding: 12,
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
                            {formatCountryMoney(item.basePriceUsd, country)} ·{" "}
                            <strong>{item.status}</strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleListingStatus(item.id)}
                          className="sl-btn sl-btn-dark"
                        >
                          {item.status === "PAUSADO" ? "Activar" : "Pausar"}
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="sl-panel sl-stack" style={{ gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                    Verificación de transportistas / couriers
                  </h2>
                  {carriers.length === 0 ? (
                    <p className="sl-card-desc">
                      No hay transportistas registrados localmente en esta vista. Gestiona
                      API keys oficiales en la consola superior.
                    </p>
                  ) : (
                    carriers.map((car) => (
                      <div
                        key={car.id}
                        style={{
                          padding: 12,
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
                          <strong>
                            {car.companyName} ({car.countryCode})
                          </strong>
                          <div className="sl-card-meta">
                            {car.docNumber} · Estado: <strong>{car.status}</strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleCarrierStatus(car.id)}
                          className="sl-btn sl-btn-primary"
                        >
                          {car.status === "Aprobado" ? "Observar" : "Aprobar"}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {view === "checkout" && (
            <div className="sl-stack">
              <button
                type="button"
                onClick={() => setView("marketplace")}
                className="sl-btn sl-btn-light"
                style={{ width: "fit-content" }}
              >
                <ArrowLeft size={15} />
                Volver al Marketplace
              </button>

              {paypalReceipt ? (
                <div
                  className="sl-panel sl-stack"
                  style={{
                    gap: 12,
                    background: "#ecfdf5",
                    borderColor: "#86efac",
                    padding: 24,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <CheckCircle2 size={24} color="#059669" />
                    <div>
                      <h1
                        style={{
                          margin: 0,
                          fontSize: 20,
                          fontWeight: 900,
                          color: "#065f46",
                        }}
                      >
                        ¡Pago real confirmado en custodia!
                      </h1>
                      <p style={{ margin: 0, fontSize: 13, color: "#047857" }}>
                        Tu dinero quedó protegido en custodia ({paypalReceipt.escrowStatus})
                        hasta confirmar la entrega.
                      </p>
                    </div>
                  </div>
                  <div
                    className="sl-panel"
                    style={{ background: "#ffffff", fontSize: 13, lineHeight: 1.7 }}
                  >
                    <div>
                      Orden PayPal: <code>{paypalReceipt.paypalOrderId}</code>
                    </div>
                    <div>
                      Captura PayPal: <code>{paypalReceipt.captureId}</code>
                    </div>
                    {paypalReceipt.trackingNumber && (
                      <div>
                        Número de guía generado:{" "}
                        <strong>{paypalReceipt.trackingNumber}</strong> (
                        {paypalReceipt.carrierName} · {paypalReceipt.eta})
                      </div>
                    )}
                    {paypalReceipt.totalAmount != null && (
                      <div>
                        Total cobrado:{" "}
                        <strong>
                          {paypalReceipt.currencyCode} {paypalReceipt.totalAmount}
                        </strong>
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="sl-btn sl-btn-primary"
                      onClick={() => setView("purchases")}
                    >
                      <PackageCheck size={15} /> Ver en Mis Compras y Tracking
                    </button>
                    <button
                      type="button"
                      className="sl-btn sl-btn-light"
                      onClick={() => {
                        setPaypalReceipt(null);
                        setView("marketplace");
                      }}
                    >
                      Seguir explorando
                    </button>
                  </div>
                </div>
              ) : !selectedItem ? (
                <div className="sl-panel sl-stack" style={{ gap: 10 }}>
                  {isProcessingPayPal ? (
                    <p className="sl-card-desc">
                      Confirmando tu pago con PayPal y generando tu guía de envío...
                    </p>
                  ) : (
                    <p className="sl-card-desc">
                      Selecciona un artículo en el Marketplace antes de continuar al pago.
                    </p>
                  )}
                  {checkoutError && (
                    <div
                      className="sl-panel"
                      style={{
                        padding: 10,
                        background: "#fff1f2",
                        borderColor: "#fecdd3",
                        color: "#9f1239",
                        fontSize: 12.5,
                      }}
                    >
                      {checkoutError}
                    </div>
                  )}
                </div>
              ) : (
                <form
                  onSubmit={handleConfirmPayPalPayment}
                  className="sl-grid-2"
                  style={{ gap: 20 }}
                >
                  <div className="sl-panel sl-stack" style={{ gap: 14 }}>
                    <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>
                      Pago protegido en Escrow · {country.flag} {country.name} (
                      {country.currency})
                    </h1>

                    <LocalPaymentsCheckoutBox
                      apiUrl={API_URL}
                      country={country}
                      currentUser={currentUser}
                      selectedItem={selectedItem}
                      saleChannel={resolveSaleChannel(selectedItem)}
                      shippingAddress={
                        checkoutShippingAddress ||
                        currentUser?.address ||
                        country.shippingAddress ||
                        ""
                      }
                      carrierName={activeCarrier.companyName}
                      committedEtaText={activeCarrier.eta || "24 a 72 horas"}
                      commissionRatePercent={
                        checkoutLegalPreview.financialBreakdownUsd
                          .platformCommissionPercent
                      }
                      legalConsentHash={lastLegalConsent?.consentHash || ""}
                      itemAmountLocal={Number(
                        (effectiveSubtotalUsd * country.rate).toFixed(2)
                      )}
                      shippingAmountLocal={Number(
                        (shippingUsd * country.rate).toFixed(2)
                      )}
                      totalAmountLocal={Number(
                        (computedTotalUsd * country.rate).toFixed(2)
                      )}
                      acceptedPolicies={acceptedPolicies}
                      paymentMethod={checkoutPaymentMethod}
                      onSelectPaymentMethod={(m) => {
                        setCheckoutError("");
                        setCheckoutPaymentMethod(m);
                      }}
                      onOpenWallet={() => setView("wallet")}
                      onError={(msg) => setCheckoutError(msg)}
                      onLocalPaymentSuccess={(info) => {
                        setPaymentSuccess(true);
                        setPaypalReceipt({
                          paypalOrderId: info.reference || `ORD-${info.order?.id}`,
                          captureId: info.provider || "WALLET_ESCROW",
                          escrowStatus:
                            info.order?.escrow_status || "HELD_UNTIL_DELIVERED",
                          trackingNumber: info.dispatchLabel?.tracking_number || "",
                          carrierName:
                            info.dispatchLabel?.carrier_name ||
                            activeCarrier.companyName,
                          eta:
                            info.dispatchLabel?.committed_eta_text ||
                            activeCarrier.eta ||
                            "24 a 72 horas",
                          totalAmount: info.order?.total_amount,
                          currencyCode: info.order?.currency_code || country.currency,
                        });
                        trackMarketingEvent("Purchase", {
                          contentId: selectedItem.dbId || selectedItem.id,
                          contentName: selectedItem.title,
                          contentCategory: selectedItem.category,
                          value: Number(
                            (computedTotalUsd * country.rate).toFixed(2)
                          ),
                          currency: country.currency,
                        });
                      }}
                    />

                    {checkoutPaymentMethod === "PAYPAL" && (
                      <div
                        className="sl-panel"
                        style={{ background: "#eff6ff", borderColor: "#93c5fd" }}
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
                          <strong style={{ fontSize: 13 }}>
                            PayPal Orders v2 (
                            {runtimeConfig.paypalEnv === "live" ? "LIVE" : "SANDBOX"})
                          </strong>
                          <button
                            type="button"
                            className="sl-btn sl-btn-light"
                            style={{ padding: "4px 10px", fontSize: 11.5 }}
                            onClick={() => setView("wallet")}
                          >
                            O usar Billetera Live
                          </button>
                        </div>
                        <p className="sl-card-meta" style={{ marginTop: 4 }}>
                          Cobro por orden sin depender de Vault v3: serás redirigido a
                          PayPal para aprobar el pago y, al regresar, se confirma la orden y
                          se genera tu guía de tracking automáticamente.
                        </p>
                      </div>
                    )}

                    <div>
                      <label
                        className="sl-card-meta"
                        style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                      >
                        Dirección exacta de entrega ({country.name}) *
                      </label>
                      <input
                        type="text"
                        value={checkoutShippingAddress}
                        onChange={(e) => setCheckoutShippingAddress(e.target.value)}
                        placeholder={`Dirección completa, zona/ciudad y teléfono en ${country.name}`}
                        className="sl-input"
                        required
                      />
                    </div>

                    <div className="sl-panel sl-stack" style={{ gap: 8, background: "var(--surface-soft)", padding: 12 }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={billingSameAsShipping}
                          onChange={(e) => setBillingSameAsShipping(e.target.checked)}
                        />
                        <span>Usar la misma dirección de entrega para facturación</span>
                      </label>
                      {!billingSameAsShipping && (
                        <div className="sl-stack" style={{ gap: 8, marginTop: 4 }}>
                          <div className="sl-grid-2" style={{ gap: 8 }}>
                            <input
                              type="text"
                              value={checkoutBillingFullName}
                              onChange={(e) => setCheckoutBillingFullName(e.target.value)}
                              placeholder="Nombre o razón social (facturación)"
                              className="sl-input"
                            />
                            <input
                              type="text"
                              value={checkoutBillingTaxId}
                              onChange={(e) => setCheckoutBillingTaxId(e.target.value)}
                              placeholder="NIT / CF / RUC"
                              className="sl-input"
                            />
                          </div>
                          <input
                            type="text"
                            value={checkoutBillingAddress}
                            onChange={(e) => setCheckoutBillingAddress(e.target.value)}
                            placeholder={`Dirección fiscal de facturación (${country.name})`}
                            className="sl-input"
                          />
                        </div>
                      )}
                    </div>

                                        {/* Regla logística: origen US -> Miami Hub (33166) -> país destino; bloquea cruce directo LatAm */}
                    {(() => {
                      const origin = String(
                        selectedItem?.originCountry ||
                          selectedItem?.origin_country_code ||
                          selectedItem?.countryCode ||
                          country.code
                      ).toUpperCase();
                      const dest = String(country.code || "GT").toUpperCase();
                      const isUsOrigin = origin === "US";
                      const isCrossBorderLatamDirect =
                        !isUsOrigin && origin && origin !== dest;

                      if (isCrossBorderLatamDirect) {
                        return (
                          <div
                            className="sl-panel"
                            style={{
                              padding: 12,
                              background: "#fff1f2",
                              borderColor: "#fecdd3",
                              color: "#9f1239",
                              fontSize: 12.5,
                            }}
                          >
                            Este lote pertenece a <strong>{origin}</strong> y no
                            admite envío directo hacia <strong>{dest}</strong>.
                            Cambia de país o elige un lote con origen{" "}
                            <strong>US</strong> vía Miami Hub (33166).
                          </div>
                        );
                      }

                      if (isUsOrigin) {
                        return (
                          <UsToMiamiShippingSelector
                            originZip={selectedItem?.originZip || "10001"}
                            destinationCountry={dest}
                            weightLb={Number(selectedItem?.weightLb || 2)}
                            onSelectShipping={(quote) =>
                              setUsMiamiShipping(quote)
                            }
                          />
                        );
                      }

                      return null;
                    })()}

                    {countryCarriers.length > 0 && (
                      <div>
                        <label
                          className="sl-card-meta"
                          style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                        >
                          Courier en {country.name}
                        </label>
                        <select
                          value={activeCarrier.id}
                          onChange={(e) => setSelectedCarrierId(e.target.value)}
                          className="sl-select"
                        >
                          {countryCarriers.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.companyName} ({c.eta}) —{" "}
                              {formatCountryMoney(c.baseRateUsd, country)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="sl-stack" style={{ gap: 8 }}>
                      <strong
                        style={{
                          fontSize: 13,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <ShieldCheck size={16} color="#059669" />
                        Políticas generales de SubastaLatam
                      </strong>
                      {PLATFORM_POLICIES.map((pol) => (
                        <div
                          key={pol.id}
                          style={{
                            padding: 10,
                            borderRadius: 10,
                            background: "var(--surface-soft)",
                            border: "1px solid var(--line)",
                            fontSize: 12,
                          }}
                        >
                          <strong>{pol.title}</strong>
                          <p className="sl-card-desc" style={{ margin: "3px 0 0" }}>
                            {pol.summary}
                          </p>
                        </div>
                      ))}
                    </div>

                    <LegalTermsGate
                      countryCode={country.code}
                      role="BUYER"
                      operationType={checkoutOperationType}
                      planId={activePlanId}
                      categoryId={checkoutCategoryId}
                      grossAmountUsd={effectiveSubtotalUsd}
                      shippingUsd={shippingUsd}
                      accessState={accessState}
                      accepted={acceptedPolicies}
                      onAcceptedChange={setAcceptedPolicies}
                      onConsentRecorded={handleRecordLegalConsent}
                    />
                  </div>

                  <div
                    className="sl-panel sl-stack"
                    style={{ gap: 12, height: "fit-content" }}
                  >
                    <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                      Resumen de pago ({country.currency})
                    </h2>
                    <p className="sl-card-desc">{selectedItem.title}</p>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12.5,
                      }}
                    >
                      <span>Subtotal</span>
                      <strong>{formatCountryMoney(effectiveSubtotalUsd, country)}</strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12.5,
                      }}
                    >
                      <span>Courier / envío</span>
                      <strong>{formatCountryMoney(shippingUsd, country)}</strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12,
                        color: "var(--muted)",
                      }}
                    >
                      <span>
                        Comisión referencial (
                        {
                          checkoutLegalPreview.financialBreakdownUsd
                            .platformCommissionPercent
                        }
                        %)
                      </span>
                      <span>
                        {formatCountryMoney(
                          checkoutLegalPreview.financialBreakdownUsd
                            .platformCommissionUsd,
                          country
                        )}
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12,
                        color: "var(--muted)",
                      }}
                    >
                      <span>
                        {checkoutLegalPreview.financialBreakdownUsd.taxLabel} estimado (
                        {checkoutLegalPreview.financialBreakdownUsd.taxRatePercent}%)
                      </span>
                      <span>
                        {formatCountryMoney(
                          checkoutLegalPreview.financialBreakdownUsd.estimatedTaxUsd,
                          country
                        )}
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 15,
                        fontWeight: 900,
                        borderTop: "1px solid var(--line)",
                        paddingTop: 10,
                      }}
                    >
                      <span>Total en {country.currency}</span>
                      <span style={{ color: "var(--brand)" }}>
                        {formatCountryMoney(computedTotalUsd, country)}
                      </span>
                    </div>

                    {lastLegalConsent?.consentHash && acceptedPolicies && (
                      <div
                        className="sl-card-meta"
                        style={{ fontSize: 11, wordBreak: "break-all" }}
                      >
                        Consentimiento registrado SHA-256:{" "}
                        <code>{lastLegalConsent.consentHash.slice(0, 20)}...</code>
                      </div>
                    )}

                    {checkoutError && (
                      <div
                        className="sl-panel"
                        style={{
                          padding: 10,
                          background: "#fff1f2",
                          borderColor: "#fecdd3",
                          color: "#9f1239",
                          fontSize: 12,
                        }}
                      >
                        {checkoutError}
                      </div>
                    )}

                    {paymentSuccess ? (
                      <div
                        className="sl-panel"
                        style={{
                          padding: 12,
                          background: "#ecfdf5",
                          borderColor: "#a7f3d0",
                          color: "#065f46",
                          fontSize: 12,
                        }}
                      >
                        <CheckCircle2 size={15} /> Pago capturado con PayPal en{" "}
                        {country.currency}.
                      </div>
                    ) : checkoutPaymentMethod === "PAYPAL" ? (
                      <button
                        type="submit"
                        disabled={isProcessingPayPal}
                        className="sl-btn sl-btn-primary"
                      >
                        <Wallet size={15} />
                        {isProcessingPayPal
                          ? "Conectando con PayPal..."
                          : "Pagar ahora con PayPal"}
                      </button>
                    ) : (
                      <div
                        className="sl-panel"
                        style={{
                          padding: 10,
                          background: "#f8fafc",
                          fontSize: 12,
                          color: "#475569",
                        }}
                      >
                        Completa el pago con el método local seleccionado arriba, o cambia
                        a <strong>PayPal LIVE</strong> si prefieres pagar en USD con PayPal.
                      </div>
                    )}
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </main>

      <LiveWonModal
        open={Boolean(wonModalData && selectedItem)}
        onClose={() => setWonModalData(null)}
        item={selectedItem}
        winnerLabel={wonModalData?.winnerLabel || "Ganador"}
        captureId={wonModalData?.captureId || ""}
        chargeStatus={wonModalData?.chargeStatus || ""}
        formattedAmount={formatCountryMoney(currentBidUsd, country)}
        formattedShipping={formatCountryMoney(shippingUsd, country)}
        formattedTotal={formatCountryMoney(currentBidUsd + shippingUsd, country)}
        countryCode={country.code}
        planId={activePlanId}
        categoryId={checkoutCategoryId}
        operationType={checkoutOperationType}
        grossAmountUsd={currentBidUsd}
        shippingUsd={shippingUsd}
        proofHash={wonModalData?.proofHash || ""}
        consentHash={lastLegalConsent?.consentHash || ""}
        settledAt={wonModalData?.settledAt || ""}
        fallbackMode={wonModalData?.fallbackMode || "PAYPAL_ORDERS_V2"}
        onRetryCheckout={() =>
          handleLiveWinnerPaymentFallback(
            selectedItem,
            wonModalData?.winningBidUsd || currentBidUsd + shippingUsd,
            "PAYPAL"
          )
        }
        onOpenWalletFallback={() =>
          handleLiveWinnerPaymentFallback(selectedItem, null, "WALLET")
        }
        onPrintReceipt={() => {
          setWonModalData(null);
          setView("live");
          window.print();
        }}
        onGoToPurchases={() => setView("purchases")}
      />

      <footer className="sl-footer">
        <div className="sl-container sl-footer-inner">
          <div>
            <strong style={{ color: "#ffffff" }}>SubastaLatam</strong> · México,
            Centroamérica, el Caribe y Sudamérica · Pagos con PayPal en moneda local.
          </div>
          <div className="sl-footer-links">
            <button type="button" onClick={() => setView("subscriptions")}>
              Suscripciones
            </button>
            <button type="button" onClick={() => setView("creators")}>
              Creadores / Afiliados
            </button>
            <button type="button" onClick={() => setView("high_value")}>
              Live Casas y Vehículos
            </button>
            <button type="button" onClick={() => setView("analytics")}>
              Analítica IA
            </button>
            <button type="button" onClick={() => setView("purchases")}>
              Mis compras
            </button>
            <button type="button" onClick={() => setView("carriers")}>
              Registro de Couriers
            </button>
            <button type="button" onClick={() => setView("support")}>
              Soporte y Bitácoras
            </button>
            <button type="button" onClick={() => setView("admin")}>
              Administración
            </button>
            <button type="button" onClick={() => setShowTermsModal(true)}>
              Términos y Condiciones
            </button>
            <button type="button" onClick={() => setShowCookieSettings(true)}>
              Cookies y Privacidad
            </button>
          </div>
        </div>
      </footer>

      {feedbackTargetOrder && (
        <FeedbackModal
          order={feedbackTargetOrder}
          apiUrl={API_URL}
          onClose={() => setFeedbackTargetOrder(null)}
          onSubmitted={() => {
            addLog({
              type: "FEEDBACK_PUBLICADO",
              actor: activeActorEmail,
              detail: `Reseña verificada publicada para la orden #${feedbackTargetOrder.id}.`,
            });
            setFeedbackTargetOrder(null);
          }}
        />
      )}

      {showTermsModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 9999,
          }}
        >
          <div
            className="sl-panel sl-stack"
            style={{ maxWidth: 640, width: "100%", maxHeight: "82vh", overflowY: "auto", gap: 12 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                Términos y Condiciones de SubastaLatam
              </h2>
              <button
                type="button"
                className="sl-btn sl-btn-light"
                onClick={() => setShowTermsModal(false)}
              >
                <X size={14} /> Cerrar
              </button>
            </div>
            {PLATFORM_POLICIES.map((pol) => (
              <div
                key={pol.id}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: "var(--surface-soft)",
                  border: "1px solid var(--line)",
                  fontSize: 12.5,
                }}
              >
                <strong>{pol.title}</strong>
                <p className="sl-card-desc" style={{ margin: "4px 0 0" }}>
                  {pol.summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <VehicleImportTermsModal
        isOpen={showVehicleImportModal}
        onClose={() => {
          setShowVehicleImportModal(false);
          setPendingVehicleCheckoutItem(null);
        }}
        apiUrl={API_URL}
        listing={pendingVehicleCheckoutItem?.item || selectedItem}
        defaultCountry={country.code}
        onVerified={(info) => {
          setVehicleImporterVerified(info);
          try {
            localStorage.setItem("subastalatam_vehicle_importer_v1", JSON.stringify(info));
          } catch {
            // ignore
          }
          addLog({
            type: "EMPRESA_IMPORTADORA_HABILITADA",
            actor: activeActorEmail,
            countryCode: info?.countryCode || country.code,
            detail: `Empresa importadora habilitada (${info?.companyName || "Empresa"} · ${info?.taxId || ""}).`,
          });
          setShowVehicleImportModal(false);
          const pending = pendingVehicleCheckoutItem;
          setPendingVehicleCheckoutItem(null);
          if (pending?.item) {
            setSelectedItemId(pending.item.id);
            const fallbackTotal =
              (activeBidByItem[pending.item.id] || pending.item.basePriceUsd) +
              (pending.item.shippingUsd || activeCarrier.baseRateUsd || 0);
            setCheckoutAmountUsd(
              pending.customUsdTotal !== null ? pending.customUsdTotal : fallbackTotal
            );
            setCheckoutShippingAddress(
              currentUser?.address || currentUser?.address_line || country.shippingAddress || ""
            );
            setAcceptedPolicies(false);
            setCheckoutError("");
            setPaymentSuccess(false);
            setPaypalReceipt(null);
            setView("checkout");
          }
        }}
      />

      <CookieConsentBanner
        forceOpen={showCookieSettings}
        onCloseForceOpen={() => setShowCookieSettings(false)}
        onConsentUpdated={(consent) =>
          addLog({
            type: "PRIVACIDAD_COOKIES",
            actor: activeActorEmail,
            detail: `Preferencias guardadas (${consent.version}): analítica=${
              consent.analytics ? "Sí" : "No"
            }, marketing=${consent.marketing ? "Sí" : "No"}.`,
          })
        }
      />
    </div>
  );
}
