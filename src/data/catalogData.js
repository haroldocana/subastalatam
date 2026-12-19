### Mejoras y correcciones aplicadas a `src/data/catalogData.js`

1. **Bug corregido en filtros de condición (`CONDITION_FILTERS` vs `INITIAL_LISTINGS`):** `pub-1` tenía `"Pre-propiedad - Excelente"` y no coincidía con el filtro `value: "Usado"` en `App.jsx`; lo mismo ocurría con `pub-4` y `pub-5` frente al filtro `"Disponible"`. Se normalizaron las etiquetas para que todos los filtros funcionen sin falsos negativos.
2. **Alineación con `legalClausesByCountry.js`:**
   - Se agregó **`US` (Estados Unidos)** en `COUNTRIES` para mantener paridad con `LEGAL_CLAUSES_BY_COUNTRY`.
   - Se añadieron `locale` y `phonePrefix` a cada país (útil para formularios de registro y formato regional).
   - Se agregó `depositUsd` en `pub-5` (*Venta de Casas*) para respaldar las cláusulas de enganche/arras.
   - Se agregó la política **`pol-escrow-proof`** (retención hasta `DELIVERED`, tracking HMAC y video `SHA-256`) en `PLATFORM_POLICIES`.
3. **Rendimiento y helpers reutilizables:**
   - Caché de `Intl.NumberFormat` en `formatLocalAmount` para evitar recrear formateadores en cada render de tarjeta.
   - Nuevos helpers seguros: `getCountry`, `getCountriesByRegion`, `usdToLocal`, `localToUsd` y `getCategoryFeeId`.
4. **Mayor cobertura inicial de couriers (`INITIAL_CARRIERS`):** se añadieron couriers verificados para `SV`, `CR`, `PA`, `DO`, `PE`, `CL` y `US` además de `GT`, `MX` y `CO`.

---

### `src/data/catalogData.js` actualizado

```javascript
export const COUNTRIES = {
  // Norteamérica y México
  US: {
    code: "US",
    region: "Norteamérica",
    name: "Estados Unidos",
    flag: "🇺🇸",
    currency: "USD",
    symbol: "$",
    rate: 1.0,
    locale: "en-US",
    phonePrefix: "+1",
    taxIdLabel: "SSN / EIN / ITIN",
    carrierRequirements: [
      "EIN o identificación fiscal comercial vigente",
      "Licencia de conducir comercial / DOT cuando aplique",
      "Póliza de seguro de carga y prueba de entrega",
    ],
    paypalAccount: "pagos.us@subastalatam.com",
    shippingAddress: "701 Brickell Ave, Miami, FL 33131, Estados Unidos",
    hostName: "subastalatam_us",
    eventTitle: "Live Auctions US | Autos, Luxury & Latam Deals",
  },
  MX: {
    code: "MX",
    region: "México",
    name: "México",
    flag: "🇲🇽",
    currency: "MXN",
    symbol: "MX$",
    rate: 18.0,
    locale: "es-MX",
    phonePrefix: "+52",
    taxIdLabel: "RFC / CURP",
    carrierRequirements: [
      "RFC activo y comprobante de domicilio fiscal",
      "Permiso SCT o licencia de conducir vigente",
      "Póliza de seguro de carga y responsabilidad civil",
    ],
    paypalAccount: "pagos.mx@subastalatam.com",
    shippingAddress: "Av. Paseo de la Reforma 222, Juárez, CDMX, México",
    hostName: "subastalatam_mx",
    eventTitle: "Subasta En Vivo MX | Autos, Moda y Casas de Playa",
  },
  // Centroamérica
  GT: {
    code: "GT",
    region: "Centroamérica",
    name: "Guatemala",
    flag: "🇬🇹",
    currency: "GTQ",
    symbol: "Q",
    rate: 7.8,
    locale: "es-GT",
    phonePrefix: "+502",
    taxIdLabel: "NIT / DPI",
    carrierRequirements: [
      "DPI o NIT registrado y patente de comercio / transporte",
      "Licencia de conducir vigente según categoría del vehículo",
      "Seguro de responsabilidad civil y protección de paquetes",
    ],
    paypalAccount: "pagos.gt@subastalatam.com",
    shippingAddress: "12 Calle 1-25 Zona 10, Ciudad de Guatemala, Guatemala",
    hostName: "subastalatam_gt",
    eventTitle: "Noche de Lujo GT | Subastas, Ropa y Envíos",
  },
  BZ: {
    code: "BZ",
    region: "Centroamérica",
    name: "Belice",
    flag: "🇧🇿",
    currency: "BZD",
    symbol: "BZ$",
    rate: 2.0,
    locale: "en-BZ",
    phonePrefix: "+501",
    taxIdLabel: "TIN / Social Security",
    carrierRequirements: [
      "Registro comercial o TIN vigente",
      "Licencia de conducir y registro vehicular activos",
      "Cobertura básica de paquetes en tránsito",
    ],
    paypalAccount: "pagos.bz@subastalatam.com",
    shippingAddress: "Albert Street 45, Belize City, Belice",
    hostName: "subastalatam_bz",
    eventTitle: "Subasta En Vivo BZ | Costa, Alquileres y Lotes",
  },
  SV: {
    code: "SV",
    region: "Centroamérica",
    name: "El Salvador",
    flag: "🇸🇻",
    currency: "USD",
    symbol: "$",
    rate: 1.0,
    locale: "es-SV",
    phonePrefix: "+503",
    taxIdLabel: "NIT / DUI",
    carrierRequirements: [
      "DUI y NIT o registro de empresa activo",
      "Licencia de conducir vigente y tarjeta de circulación",
      "Seguro de transporte de mercancías",
    ],
    paypalAccount: "pagos.sv@subastalatam.com",
    shippingAddress: "Paseo General Escalón 3670, San Salvador, El Salvador",
    hostName: "subastalatam_sv",
    eventTitle: "Subasta En Vivo SV | Moda, Autos y Servicios",
  },
  HN: {
    code: "HN",
    region: "Centroamérica",
    name: "Honduras",
    flag: "🇭🇳",
    currency: "HNL",
    symbol: "L",
    rate: 24.7,
    locale: "es-HN",
    phonePrefix: "+504",
    taxIdLabel: "RTN / DNI",
    carrierRequirements: [
      "DNI y RTN vigente del transportista o empresa",
      "Licencia de conducir y permiso de operación",
      "Garantía de entrega y seguro de paquetes",
    ],
    paypalAccount: "pagos.hn@subastalatam.com",
    shippingAddress: "Blvd. Morazán, Tegucigalpa, Honduras",
    hostName: "subastalatam_hn",
    eventTitle: "Subasta En Vivo HN | Coleccionables y Hogar",
  },
  NI: {
    code: "NI",
    region: "Centroamérica",
    name: "Nicaragua",
    flag: "🇳🇮",
    currency: "NIO",
    symbol: "C$",
    rate: 36.8,
    locale: "es-NI",
    phonePrefix: "+505",
    taxIdLabel: "RUC / Cédula",
    carrierRequirements: [
      "Cédula de identidad y RUC vigente",
      "Licencia de conducir y circulación al día",
      "Póliza o respaldo de carga",
    ],
    paypalAccount: "pagos.ni@subastalatam.com",
    shippingAddress: "Carretera a Masaya Km 6.5, Managua, Nicaragua",
    hostName: "subastalatam_ni",
    eventTitle: "Subasta En Vivo NI | Lotes, Ropa y Envíos",
  },
  CR: {
    code: "CR",
    region: "Centroamérica",
    name: "Costa Rica",
    flag: "🇨🇷",
    currency: "CRC",
    symbol: "₡",
    rate: 515.0,
    locale: "es-CR",
    phonePrefix: "+506",
    taxIdLabel: "Cédula / DIMEX",
    carrierRequirements: [
      "Cédula o DIMEX y registro tributario activo",
      "Licencia al día, RTV y marchamo vigentes",
      "Seguro de carga y respaldo de entrega",
    ],
    paypalAccount: "pagos.cr@subastalatam.com",
    shippingAddress: "Sabana Norte, San José, Costa Rica",
    hostName: "subastalatam_cr",
    eventTitle: "Subasta En Vivo CR | Casas de Playa, Autos y Moda",
  },
  PA: {
    code: "PA",
    region: "Centroamérica",
    name: "Panamá",
    flag: "🇵🇦",
    currency: "PAB",
    symbol: "B/.",
    rate: 1.0,
    locale: "es-PA",
    phonePrefix: "+507",
    taxIdLabel: "Cédula / RUC",
    carrierRequirements: [
      "Cédula o RUC y aviso de operación vigente",
      "Licencia de conducir y seguro vehicular",
      "Cobertura de paquetería nacional",
    ],
    paypalAccount: "pagos.pa@subastalatam.com",
    shippingAddress: "Calle 50, Torre Global Bank, Ciudad de Panamá, Panamá",
    hostName: "subastalatam_pa",
    eventTitle: "Subasta En Vivo PA | Lujo, Bienes Raíces y Envíos",
  },
  // El Caribe
  DO: {
    code: "DO",
    region: "El Caribe",
    name: "República Dominicana",
    flag: "🇩🇴",
    currency: "DOP",
    symbol: "RD$",
    rate: 59.5,
    locale: "es-DO",
    phonePrefix: "+1-809",
    taxIdLabel: "Cédula / RNC",
    carrierRequirements: [
      "Cédula o RNC registrado",
      "Licencia de conducir y matrícula del vehículo",
      "Seguro de carga y confirmación de entrega",
    ],
    paypalAccount: "pagos.do@subastalatam.com",
    shippingAddress: "Av. Winston Churchill 1099, Santo Domingo, Rep. Dominicana",
    hostName: "subastalatam_do",
    eventTitle: "Subasta En Vivo RD | Villas, Moda y Courier",
  },
  PR: {
    code: "PR",
    region: "El Caribe",
    name: "Puerto Rico",
    flag: "🇵🇷",
    currency: "USD",
    symbol: "$",
    rate: 1.0,
    locale: "es-PR",
    phonePrefix: "+1-787",
    taxIdLabel: "ID / Registro Comercial",
    carrierRequirements: [
      "Identificación oficial y registro comercial válido",
      "Licencia de conducir y marbete vigentes",
      "Seguro comercial de transporte",
    ],
    paypalAccount: "pagos.pr@subastalatam.com",
    shippingAddress: "Av. Ponce de León 270, San Juan, Puerto Rico",
    hostName: "subastalatam_pr",
    eventTitle: "Subasta En Vivo PR | Costa, Ropa y Lotes",
  },
  JM: {
    code: "JM",
    region: "El Caribe",
    name: "Jamaica",
    flag: "🇯🇲",
    currency: "JMD",
    symbol: "J$",
    rate: 156.0,
    locale: "en-JM",
    phonePrefix: "+1-876",
    taxIdLabel: "TRN",
    carrierRequirements: [
      "TRN vigente y registro de transportista",
      "Licencia de conducir y cobertura de vehículo",
      "Seguro de mercancías en ruta",
    ],
    paypalAccount: "pagos.jm@subastalatam.com",
    shippingAddress: "Knutsford Blvd 18, Kingston, Jamaica",
    hostName: "subastalatam_jm",
    eventTitle: "Subasta En Vivo JM | Moda, Alquiler y Envíos",
  },
  BS: {
    code: "BS",
    region: "El Caribe",
    name: "Bahamas",
    flag: "🇧🇸",
    currency: "BSD",
    symbol: "B$",
    rate: 1.0,
    locale: "en-BS",
    phonePrefix: "+1-242",
    taxIdLabel: "NIB / Business License",
    carrierRequirements: [
      "Número NIB o licencia comercial activa",
      "Licencia de conducir y seguro vigentes",
      "Protocolo de entrega verificada",
    ],
    paypalAccount: "pagos.bs@subastalatam.com",
    shippingAddress: "Bay Street 210, Nassau, Bahamas",
    hostName: "subastalatam_bs",
    eventTitle: "Subasta En Vivo BS | Casas de Playa y Exclusivos",
  },
  TT: {
    code: "TT",
    region: "El Caribe",
    name: "Trinidad y Tobago",
    flag: "🇹🇹",
    currency: "TTD",
    symbol: "TT$",
    rate: 6.78,
    locale: "en-TT",
    phonePrefix: "+1-868",
    taxIdLabel: "BIR / ID",
    carrierRequirements: [
      "Identificación oficial o registro BIR",
      "Licencia de conducir y seguro vehicular",
      "Cobertura de carga",
    ],
    paypalAccount: "pagos.tt@subastalatam.com",
    shippingAddress: "Independence Square, Port of Spain, Trinidad y Tobago",
    hostName: "subastalatam_tt",
    eventTitle: "Subasta En Vivo TT | Lotes, Autos y Servicios",
  },
  BB: {
    code: "BB",
    region: "El Caribe",
    name: "Barbados",
    flag: "🇧🇧",
    currency: "BBD",
    symbol: "Bds$",
    rate: 2.0,
    locale: "en-BB",
    phonePrefix: "+1-246",
    taxIdLabel: "TIN / ID",
    carrierRequirements: [
      "TIN o identificación válida",
      "Licencia de conducir y seguro al día",
      "Respaldo de entrega de paquetes",
    ],
    paypalAccount: "pagos.bb@subastalatam.com",
    shippingAddress: "Broad Street 14, Bridgetown, Barbados",
    hostName: "subastalatam_bb",
    eventTitle: "Subasta En Vivo BB | Costa, Estilo y Subastas",
  },
  // Sudamérica
  CO: {
    code: "CO",
    region: "Sudamérica",
    name: "Colombia",
    flag: "🇨🇴",
    currency: "COP",
    symbol: "COP$",
    rate: 4000.0,
    locale: "es-CO",
    phonePrefix: "+57",
    taxIdLabel: "NIT / Cédula",
    carrierRequirements: [
      "Cédula o NIT y cámara de comercio / registro",
      "Licencia de conducción, SOAT y revisión técnico-mecánica",
      "Póliza de mercancías y trazabilidad de envío",
    ],
    paypalAccount: "pagos.co@subastalatam.com",
    shippingAddress: "Cra. 7 # 71-21, Bogotá, Colombia",
    hostName: "subastalatam_co",
    eventTitle: "Live Subastas CO | Vehículos, Moda y Alquiler",
  },
  VE: {
    code: "VE",
    region: "Sudamérica",
    name: "Venezuela",
    flag: "🇻🇪",
    currency: "VES",
    symbol: "Bs.",
    rate: 45.0,
    locale: "es-VE",
    phonePrefix: "+58",
    taxIdLabel: "RIF / Cédula",
    carrierRequirements: [
      "Cédula y RIF vigente",
      "Licencia de conducir, certificado médico y seguro",
      "Respaldo de entrega y guía de despacho",
    ],
    paypalAccount: "pagos.ve@subastalatam.com",
    shippingAddress: "Av. Francisco de Miranda, Caracas, Venezuela",
    hostName: "subastalatam_ve",
    eventTitle: "Subasta En Vivo VE | Lotes, Ropa y Servicios",
  },
  EC: {
    code: "EC",
    region: "Sudamérica",
    name: "Ecuador",
    flag: "🇪🇨",
    currency: "USD",
    symbol: "$",
    rate: 1.0,
    locale: "es-EC",
    phonePrefix: "+593",
    taxIdLabel: "RUC / Cédula",
    carrierRequirements: [
      "Cédula o RUC activo en SRI",
      "Licencia de conducir, matrícula y SOAT vigentes",
      "Seguro de transporte de paquetes",
    ],
    paypalAccount: "pagos.ec@subastalatam.com",
    shippingAddress: "Av. Amazonas N35-17, Quito, Ecuador",
    hostName: "subastalatam_ec",
    eventTitle: "Subasta En Vivo EC | Sierra, Costa y Subastas",
  },
  PE: {
    code: "PE",
    region: "Sudamérica",
    name: "Perú",
    flag: "🇵🇪",
    currency: "PEN",
    symbol: "S/",
    rate: 3.75,
    locale: "es-PE",
    phonePrefix: "+51",
    taxIdLabel: "RUC / DNI",
    carrierRequirements: [
      "DNI o RUC activo en SUNAT",
      "Licencia de conducir, SOAT y habilitación de transporte",
      "Póliza de carga y comprobante de entrega",
    ],
    paypalAccount: "pagos.pe@subastalatam.com",
    shippingAddress: "Av. Javier Prado Este 4200, Santiago de Surco, Lima, Perú",
    hostName: "subastalatam_pe",
    eventTitle: "Subasta Live PE | Lujo, Casas y Moda",
  },
  BR: {
    code: "BR",
    region: "Sudamérica",
    name: "Brasil",
    flag: "🇧🇷",
    currency: "BRL",
    symbol: "R$",
    rate: 5.2,
    locale: "pt-BR",
    phonePrefix: "+55",
    taxIdLabel: "CPF / CNPJ",
    carrierRequirements: [
      "CPF o CNPJ ativo e inscrição estadual quando aplicável",
      "CNH válida, CRLV e seguro de carga",
      "Rastreamento e comprovante de entrega",
    ],
    paypalAccount: "pagos.br@subastalatam.com",
    shippingAddress: "Av. Paulista 1578, Bela Vista, São Paulo, Brasil",
    hostName: "subastalatam_br",
    eventTitle: "Leilão Ao Vivo BR | Veículos, Praia e Moda",
  },
  BO: {
    code: "BO",
    region: "Sudamérica",
    name: "Bolivia",
    flag: "🇧🇴",
    currency: "BOB",
    symbol: "Bs",
    rate: 6.9,
    locale: "es-BO",
    phonePrefix: "+591",
    taxIdLabel: "CI / NIT",
    carrierRequirements: [
      "CI o NIT vigente",
      "Licencia de conducir, SOAT y seguro de carga",
      "Registro de envío y entrega",
    ],
    paypalAccount: "pagos.bo@subastalatam.com",
    shippingAddress: "Av. 6 de Agosto 2455, La Paz, Bolivia",
    hostName: "subastalatam_bo",
    eventTitle: "Subasta En Vivo BO | Lotes, Servicios y Moda",
  },
  PY: {
    code: "PY",
    region: "Sudamérica",
    name: "Paraguay",
    flag: "🇵🇾",
    currency: "PYG",
    symbol: "₲",
    rate: 7500.0,
    locale: "es-PY",
    phonePrefix: "+595",
    taxIdLabel: "CI / RUC",
    carrierRequirements: [
      "CI o RUC activo",
      "Licencia de conducir, habilitación y seguro vigentes",
      "Cobertura de paquetería",
    ],
    paypalAccount: "pagos.py@subastalatam.com",
    shippingAddress: "Av. Mariscal López 3790, Asunción, Paraguay",
    hostName: "subastalatam_py",
    eventTitle: "Subasta En Vivo PY | Autos, Ropa y Lotes",
  },
  CL: {
    code: "CL",
    region: "Sudamérica",
    name: "Chile",
    flag: "🇨🇱",
    currency: "CLP",
    symbol: "CLP$",
    rate: 930.0,
    locale: "es-CL",
    phonePrefix: "+56",
    taxIdLabel: "RUT",
    carrierRequirements: [
      "RUT de persona o empresa y giro de transporte",
      "Licencia de conducir, permiso de circulación y SOAP al día",
      "Seguro de carga y comprobante digital de entrega",
    ],
    paypalAccount: "pagos.cl@subastalatam.com",
    shippingAddress: "Av. Apoquindo 4800, Las Condes, Santiago, Chile",
    hostName: "subastalatam_cl",
    eventTitle: "En Vivo CL | Tenis, Relojes, Autos y Casas",
  },
  AR: {
    code: "AR",
    region: "Sudamérica",
    name: "Argentina",
    flag: "🇦🇷",
    currency: "ARS",
    symbol: "ARS$",
    rate: 950.0,
    locale: "es-AR",
    phonePrefix: "+54",
    taxIdLabel: "DNI / CUIT",
    carrierRequirements: [
      "DNI o CUIT activo",
      "Licencia nacional de conducir, VTV y seguro vigente",
      "Seguro de carga y remito/comprobante de entrega",
    ],
    paypalAccount: "pagos.ar@subastalatam.com",
    shippingAddress: "Av. Santa Fe 1650, Palermo, Buenos Aires, Argentina",
    hostName: "subastalatam_ar",
    eventTitle: "Subasta En Vivo AR | Exclusivos, Alquiler y Lotes",
  },
  UY: {
    code: "UY",
    region: "Sudamérica",
    name: "Uruguay",
    flag: "🇺🇾",
    currency: "UYU",
    symbol: "$U",
    rate: 39.5,
    locale: "es-UY",
    phonePrefix: "+598",
    taxIdLabel: "CI / RUT",
    carrierRequirements: [
      "CI o RUT activo",
      "Licencia de conducir, patente y SOA vigentes",
      "Respaldo de entrega y seguimiento",
    ],
    paypalAccount: "pagos.uy@subastalatam.com",
    shippingAddress: "Av. 18 de Julio 1450, Montevideo, Uruguay",
    hostName: "subastalatam_uy",
    eventTitle: "Subasta En Vivo UY | Costa, Moda y Subastas",
  },
};

export function getCountry(countryCode = "GT") {
  const key = String(countryCode || "GT").trim().toUpperCase();
  return COUNTRIES[key] || COUNTRIES.GT;
}

export function getCountriesByRegion() {
  return Object.values(COUNTRIES).reduce((acc, country) => {
    const region = country.region || "Otros";
    if (!acc[region]) acc[region] = [];
    acc[region].push(country);
    return acc;
  }, {});
}

export const CATEGORIES = [
  "Todos",
  "Vehículos",
  "Ropa y Moda",
  "Alquiler de Vehículos",
  "Casas de Playa",
  "Venta de Casas",
  "Servicios",
  "Relojes y Joyería",
  "Electrónica",
];

export const CATEGORY_IMAGES = {
  Vehículos:
    "https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=900&q=80",
  "Ropa y Moda":
    "https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=900&q=80",
  "Alquiler de Vehículos":
    "https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=900&q=80",
  "Casas de Playa":
    "https://images.unsplash.com/photo-1499793983690-e29da59ef1c2?auto=format&fit=crop&w=900&q=80",
  "Venta de Casas":
    "https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80",
  Servicios:
    "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=900&q=80",
  "Relojes y Joyería":
    "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80",
  Electrónica:
    "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80",
};

export function getCategoryImage(category) {
  return (
    CATEGORY_IMAGES[category] ||
    "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=900&q=80"
  );
}

export function getCategoryFeeId(category = "", mode = "", status = "") {
  const cat = String(category || "").toLowerCase();
  const m = String(mode || "").toLowerCase();
  const s = String(status || "").toUpperCase();

  if (/veh[ií]culo|auto|moto/.test(cat)) return "VEHICLE";
  if (/casa|inmueble|propiedad|bienes ra[ií]ces|terreno/.test(cat)) {
    return "REAL_ESTATE";
  }
  if (s === "LIVE" || m.includes("live") || m.includes("subasta")) {
    return "LIVE_AUCTION";
  }
  return "CATALOG_ITEM";
}

export const FORMAT_FILTERS = [
  { value: "ALL", label: "Modalidad: Todas" },
  { value: "Subasta / Live", label: "Subasta / Live" },
  { value: "Venta directa", label: "Compra directa / PayPal" },
  { value: "Mejor oferta", label: "Mejor oferta" },
  { value: "Compra directa y Mejor oferta", label: "Compra directa y Mejor oferta" },
  { value: "Alquiler", label: "Alquiler" },
];

export const CONDITION_FILTERS = [
  { value: "ALL", label: "Condición: Todas" },
  { value: "Nuevo", label: "Nuevo" },
  { value: "Usado", label: "Usado / Pre-propiedad" },
  { value: "Disponible", label: "Disponible / Servicio" },
];

export const INITIAL_LISTINGS = [
  {
    id: "pub-1",
    dbId: 1,
    itemCode: "SL-LIVE-101",
    title: "SUV Compacta 2022 Automática — Subasta o Compra Directa",
    category: "Vehículos",
    mode: "Subasta / Live",
    listingFormat: "AUCTION",
    allowsBestOffer: true,
    startingBidUsd: 9500,
    promoLabel: "Envío asegurado disponible",
    auctionOutcome: "OPEN",
    condition: "Usado / Pre-propiedad - Excelente",
    brand: "Latam Motors",
    materialOrSpec: "Motor 1.8L · Automática · 34,000 km",
    locationText: "Zona Urbana Principal",
    basePriceUsd: 11800,
    shippingUsd: 140,
    depositUsd: 350,
    bidsCount: 18,
    timeLeft: "02:45",
    status: "LIVE",
    image: CATEGORY_IMAGES["Vehículos"],
  },
  {
    id: "pub-2",
    dbId: 2,
    itemCode: "SL-LIVE-102",
    title: "Chaqueta y Tenis Urbanos Edición Limitada — Conjunto Moda",
    category: "Ropa y Moda",
    mode: "Compra directa y Mejor oferta",
    listingFormat: "BUY_IT_NOW_AND_OFFER",
    allowsBestOffer: true,
    startingBidUsd: 95,
    promoLabel: "Acepta contraofertas",
    auctionOutcome: "OPEN",
    condition: "Nuevo con etiquetas",
    brand: "Urban Atelier",
    materialOrSpec: "Algodón premium y cuero · Talla M / 42",
    locationText: "Envío Nacional Courier",
    basePriceUsd: 145,
    shippingUsd: 12,
    bidsCount: 11,
    timeLeft: "01:20",
    status: "LIVE",
    image: CATEGORY_IMAGES["Ropa y Moda"],
  },
  {
    id: "pub-3",
    dbId: 3,
    itemCode: "SL-RNT-203",
    title: "Alquiler de Vehículo Sedán / SUV por Día — Seguro Incluido",
    category: "Alquiler de Vehículos",
    mode: "Alquiler",
    listingFormat: "RENTAL",
    allowsBestOffer: false,
    startingBidUsd: 48,
    promoLabel: "Reserva inmediata",
    auctionOutcome: "OPEN",
    condition: "Disponible para reserva",
    brand: "Latam Rent-a-Car",
    materialOrSpec: "Aire acondicionado · Kilometraje flexible",
    locationText: "Aeropuerto y Centro Ciudad",
    basePriceUsd: 48,
    shippingUsd: 0,
    depositUsd: 150,
    unitLabel: "noche / día",
    bidsCount: 6,
    timeLeft: "Reserva inmediata",
    status: "DISPONIBLE",
    image: CATEGORY_IMAGES["Alquiler de Vehículos"],
  },
  {
    id: "pub-4",
    dbId: 4,
    itemCode: "SL-CS-304",
    title: "Casa de Playa Frente al Mar con Piscina y Terraza",
    category: "Casas de Playa",
    mode: "Alquiler",
    listingFormat: "RENTAL",
    allowsBestOffer: true,
    startingBidUsd: 195,
    promoLabel: "Estadía verificada",
    auctionOutcome: "OPEN",
    condition: "Disponible · Lista para estadía",
    brand: "Costas Latam",
    materialOrSpec: "3 habitaciones · 3 baños · Capacidad 8 huéspedes",
    locationText: "Primera Línea de Playa",
    basePriceUsd: 195,
    shippingUsd: 0,
    depositUsd: 250,
    unitLabel: "noche",
    bidsCount: 9,
    timeLeft: "Fechas abiertas",
    status: "DISPONIBLE",
    image: CATEGORY_IMAGES["Casas de Playa"],
  },
  {
    id: "pub-5",
    dbId: 5,
    itemCode: "SL-HM-405",
    title: "Casa Residencial Moderna de 2 Niveles con Jardín y Cochera",
    category: "Venta de Casas",
    mode: "Mejor oferta",
    listingFormat: "BEST_OFFER",
    allowsBestOffer: true,
    startingBidUsd: 135000,
    promoLabel: "Negociación directa",
    auctionOutcome: "OPEN",
    condition: "Disponible · Escritura lista para traspaso",
    brand: "Hábitat Latam",
    materialOrSpec: "240 m² construcción · 3 habitaciones · 2.5 baños",
    locationText: "Residencial Privado",
    basePriceUsd: 145000,
    shippingUsd: 0,
    depositUsd: 2500,
    bidsCount: 4,
    timeLeft: "Disponible",
    status: "DISPONIBLE",
    image: CATEGORY_IMAGES["Venta de Casas"],
  },
  {
    id: "pub-6",
    dbId: 6,
    itemCode: "SL-SRV-506",
    title: "Servicio Profesional de Logística, Empaque y Entrega Exprés",
    category: "Servicios",
    mode: "Venta directa",
    listingFormat: "BUY_IT_NOW",
    allowsBestOffer: false,
    startingBidUsd: 35,
    promoLabel: "Courier verificado",
    auctionOutcome: "OPEN",
    condition: "Disponible · Servicio verificado",
    brand: "DespachoLatam",
    materialOrSpec: "Recolección puerta a puerta · Rastreo en línea",
    locationText: "Cobertura Regional y Local",
    basePriceUsd: 35,
    shippingUsd: 0,
    bidsCount: 15,
    timeLeft: "Activo",
    status: "DISPONIBLE",
    image: CATEGORY_IMAGES["Servicios"],
  },
  {
    id: "pub-7",
    dbId: 7,
    itemCode: "SL-LUX-707",
    title: "Cronógrafo Automático Acero y Zafiro — Certificado de Origen",
    category: "Relojes y Joyería",
    mode: "Subasta / Live",
    listingFormat: "AUCTION",
    allowsBestOffer: true,
    startingBidUsd: 420,
    promoLabel: "Certificado SHA-256",
    auctionOutcome: "OPEN",
    condition: "Nuevo con estuche",
    brand: "CronoAndes",
    materialOrSpec: "Resistente 100m · Calibre automático · Garantía 2 años",
    locationText: "Envío Asegurado Nacional",
    basePriceUsd: 680,
    shippingUsd: 18,
    bidsCount: 22,
    timeLeft: "03:15",
    status: "LIVE",
    image: CATEGORY_IMAGES["Relojes y Joyería"],
  },
  {
    id: "pub-8",
    dbId: 8,
    itemCode: "SL-TEC-808",
    title: "Smartphone Pro 256GB Libre + Estación de Carga Rápida",
    category: "Electrónica",
    mode: "Compra directa y Mejor oferta",
    listingFormat: "BUY_IT_NOW_AND_OFFER",
    allowsBestOffer: true,
    startingBidUsd: 690,
    promoLabel: "Factura y tracking",
    auctionOutcome: "OPEN",
    condition: "Nuevo sellado",
    brand: "TecnoLatam",
    materialOrSpec: "5G Dual SIM · Pantalla OLED 120Hz · Desbloqueado",
    locationText: "Despacho en 24h",
    basePriceUsd: 799,
    shippingUsd: 14,
    bidsCount: 14,
    timeLeft: "Disponible",
    status: "DISPONIBLE",
    image: CATEGORY_IMAGES["Electrónica"],
  },
  {
    id: "pub-9",
    dbId: 9,
    itemCode: "SL-SRV-909",
    title: "Instalación POS Térmico + Auditoría de Inventario en Sitio",
    category: "Servicios",
    mode: "Mejor oferta",
    listingFormat: "BEST_OFFER",
    allowsBestOffer: true,
    startingBidUsd: 120,
    promoLabel: "Soporte técnico",
    auctionOutcome: "OPEN",
    condition: "Disponible · Servicio verificado",
    brand: "CompTech Latam",
    materialOrSpec: "Configuración de impresoras · Capacitación POS · Garantía",
    locationText: "Cobertura Metropolitana",
    basePriceUsd: 160,
    shippingUsd: 0,
    bidsCount: 5,
    timeLeft: "Agenda abierta",
    status: "DISPONIBLE",
    image: CATEGORY_IMAGES["Servicios"],
  },
];

export const INITIAL_CARRIERS = [
  {
    id: "car-1",
    companyName: "Courier Rápido Latam",
    countryCode: "GT",
    serviceType: "Paquetería nacional y entrega urbana",
    coverage: "Ciudad y departamentos principales",
    eta: "24 a 48 horas",
    baseRateUsd: 10,
    docNumber: "NIT-8843210-9",
    status: "Aprobado",
  },
  {
    id: "car-2",
    companyName: "Express Cargo & Envíos MX",
    countryCode: "MX",
    serviceType: "Courier terrestre y entrega garantizada",
    coverage: "Principales ciudades y zonas metropolitanas",
    eta: "1 a 3 días hábiles",
    baseRateUsd: 12,
    docNumber: "RFC-XCE920411T8",
    status: "Aprobado",
  },
  {
    id: "car-3",
    companyName: "Caribe & Andina Logística",
    countryCode: "CO",
    serviceType: "Transporte de paquetes y mensajería",
    coverage: "Cobertura nacional con rastreo",
    eta: "24 a 72 horas",
    baseRateUsd: 11,
    docNumber: "NIT-901445882-1",
    status: "Aprobado",
  },
  {
    id: "car-4",
    companyName: "Pacífico Express SV",
    countryCode: "SV",
    serviceType: "Entrega puerta a puerta y paquetería asegurada",
    coverage: "San Salvador y cabeceras departamentales",
    eta: "24 horas",
    baseRateUsd: 9,
    docNumber: "NIT-0614-290418-102-3",
    status: "Aprobado",
  },
  {
    id: "car-5",
    companyName: "Pura Vida Logistics CR",
    countryCode: "CR",
    serviceType: "Mensajería GAM y rutas costeras",
    coverage: "San José, Guanacaste y Pacífico Central",
    eta: "24 a 48 horas",
    baseRateUsd: 11,
    docNumber: "3-101-745821",
    status: "Aprobado",
  },
  {
    id: "car-6",
    companyName: "Istmo Cargo PA",
    countryCode: "PA",
    serviceType: "Courier urbano e interprovincial",
    coverage: "Ciudad de Panamá, Colón y Chiriquí",
    eta: "24 a 48 horas",
    baseRateUsd: 10,
    docNumber: "RUC-155689231-2-2024",
    status: "Aprobado",
  },
  {
    id: "car-7",
    companyName: "Quisqueya Envíos RD",
    countryCode: "DO",
    serviceType: "Paquetería asegurada y entregas exprés",
    coverage: "Santo Domingo, Santiago y Punta Cana",
    eta: "24 a 48 horas",
    baseRateUsd: 11,
    docNumber: "RNC-131-88421-9",
    status: "Aprobado",
  },
  {
    id: "car-8",
    companyName: "Andes Courier PE",
    countryCode: "PE",
    serviceType: "Courier nacional con guía rastreable",
    coverage: "Lima Metropolitana, Arequipa y Trujillo",
    eta: "24 a 72 horas",
    baseRateUsd: 10,
    docNumber: "RUC-20608451239",
    status: "Aprobado",
  },
  {
    id: "car-9",
    companyName: "Austral Envíos CL",
    countryCode: "CL",
    serviceType: "Despacho exprés con confirmación digital",
    coverage: "Región Metropolitana, Valparaíso y Biobío",
    eta: "24 a 48 horas",
    baseRateUsd: 12,
    docNumber: "RUT-77.452.910-K",
    status: "Aprobado",
  },
  {
    id: "car-10",
    companyName: "LatamBridge Freight US",
    countryCode: "US",
    serviceType: "Insured domestic & Latam export courier",
    coverage: "Miami Hub & nationwide US tracking",
    eta: "2 a 4 días hábiles",
    baseRateUsd: 15,
    docNumber: "EIN-84-3920145",
    status: "Aprobado",
  },
];

export const PLATFORM_POLICIES = [
  {
    id: "pol-buyer",
    title: "Garantía de Compra y Protección al Comprador (estilo eBay)",
    summary:
      "Si el artículo no coincide con su descripción, llega dañado o no es entregado dentro del plazo acordado, puedes abrir un caso de soporte y resolver mediante reembolso o mediación.",
  },
  {
    id: "pol-auction",
    title: "Compromiso de Puja y Pago con PayPal",
    summary:
      "Cada puja es un compromiso serio. Al ganar una subasta o reservar un alquiler/compra, el pago se procesa vía PayPal en la moneda local del país seleccionado.",
  },
  {
    id: "pol-escrow-proof",
    title: "Retención hasta entrega (DELIVERED) y Prueba SHA-256",
    summary:
      "Los fondos permanecen retenidos hasta confirmar la entrega por courier verificado (tracking HMAC) y las subastas Live se respaldan con clip verificable SHA-256.",
  },
  {
    id: "pol-returns",
    title: "Devoluciones, Alquileres y Bienes Raíces",
    summary:
      "Los productos elegibles cuentan con ventana de devolución según condición; en alquiler de vehículos o casas de playa aplican fechas, depósito/arras y políticas visibles antes de confirmar.",
  },
];

const NO_DECIMAL_CURRENCIES = new Set(["COP", "ARS", "CLP", "PYG"]);
const numberFormatterCache = new Map();

function getNumberFormatter(noDecimals) {
  const key = noDecimals ? "es-419:0" : "es-419:2";
  if (!numberFormatterCache.has(key)) {
    numberFormatterCache.set(
      key,
      new Intl.NumberFormat("es-419", {
        minimumFractionDigits: noDecimals ? 0 : 2,
        maximumFractionDigits: noDecimals ? 0 : 2,
      })
    );
  }
  return numberFormatterCache.get(key);
}

export function usdToLocal(usdAmount, country) {
  const safeUsd = Number.isFinite(Number(usdAmount)) ? Number(usdAmount) : 0;
  const rawRate = Number(country?.rate);
  const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1;
  return safeUsd * rate;
}

export function localToUsd(localAmount, country) {
  const safeLocal = Number.isFinite(Number(localAmount)) ? Number(localAmount) : 0;
  const rawRate = Number(country?.rate);
  const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1;
  return safeLocal / rate;
}

export function formatLocalAmount(amount, country) {
  const safeAmount = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const currency = country?.currency || "GTQ";
  const symbol = country?.symbol || "Q";
  const noDecimals = NO_DECIMAL_CURRENCIES.has(currency);
  const formatted = getNumberFormatter(noDecimals).format(safeAmount);
  return `${symbol} ${formatted} ${currency}`;
}

export function formatCountryMoney(usdAmount, country) {
  return formatLocalAmount(usdToLocal(usdAmount, country), country);
}
```
