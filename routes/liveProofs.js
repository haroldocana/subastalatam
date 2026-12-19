import crypto from "crypto";
import express from "express";
import multer from "multer";
import pg from "pg";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const router = express.Router();

const maxClipMb = Math.min(
  250,
  Math.max(1, Number(process.env.PROOF_CLIP_MAX_MB) || 35)
);
const presignTtlSeconds = Math.min(
  3600,
  Math.max(60, Number(process.env.PROOF_PRESIGN_TTL_SECONDS) || 600)
);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxClipMb * 1024 * 1024 },
});

const ALLOWED_MIME_TYPES = new Set([
  "video/webm",
  "video/mp4",
  "video/quicktime",
]);

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_URL?.includes("supabase") ||
    process.env.DATABASE_URL?.includes("render.com")
      ? { rejectUnauthorized: false }
      : false,
});

const s3 = new S3Client({
  region: process.env.WASABI_REGION || "us-central-1",
  endpoint:
    process.env.WASABI_ENDPOINT || "https://s3.us-central-1.wasabisys.com",
  credentials: {
    accessKeyId: process.env.WASABI_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.WASABI_SECRET_ACCESS_KEY || "",
  },
  forcePathStyle: true,
});

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function normalizeMimeType(rawMime = "") {
  return String(rawMime || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

function isAdminUser(user) {
  if (!user) return false;
  if (String(user.role_type || "").toUpperCase() === "ADMIN") return true;
  const adminEmails = (process.env.ADMIN_EMAILS || "haroldocana@comptech.lat")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return adminEmails.includes(String(user.email || "").trim().toLowerCase());
}

function signCertificatePayload(payload) {
  const secret = process.env.PROOF_CERT_SECRET;
  if (!secret) return null;
  return crypto
    .createHmac("sha256", secret)
    .update(JSON.stringify(payload))
    .digest("hex");
}

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

function canUploadProof(user, listing) {
  if (!user || !listing) return false;
  if (isAdminUser(user)) return true;
  return Number(listing.seller_user_id) === Number(user.id);
}

function canReadProof(user, listing) {
  if (!user || !listing) return false;
  if (isAdminUser(user)) return true;
  const uid = Number(user.id);
  return (
    Number(listing.seller_user_id) === uid ||
    Number(listing.winner_user_id) === uid
  );
}

function parsePositiveInt(val) {
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function handleClipUpload(req, res, next) {
  upload.single("clip")(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: `El clip excede el límite permitido de ${maxClipMb} MB.`,
      });
    }
    return res
      .status(400)
      .json({ error: err.message || "Error al procesar el clip." });
  });
}

// 1. Subir clip ganador + SHA-256 + metadata a Wasabi S3
router.post("/api/live/proof-clip", handleClipUpload, async (req, res) => {
  const client = await pool.connect();
  try {
    const file = req.file;
    if (!file || !file.buffer?.length) {
      return res
        .status(400)
        .json({ error: "Falta el archivo de video (campo clip)." });
    }

    const baseMime = normalizeMimeType(file.mimetype);
    if (!ALLOWED_MIME_TYPES.has(baseMime)) {
      return res.status(415).json({
        error: `Formato de video no permitido (${file.mimetype}). Usa webm, mp4 o mov.`,
      });
    }

    const listingId = parsePositiveInt(req.body?.listingId);
    if (!listingId) {
      return res.status(400).json({ error: "listingId válido es obligatorio." });
    }

    const { rows: listingRows } = await client.query(
      "SELECT * FROM public.listings WHERE id = $1 LIMIT 1",
      [listingId]
    );
    if (listingRows.length === 0) {
      return res.status(404).json({ error: "Lote no encontrado." });
    }

    const listing = listingRows[0];
    if (!canUploadProof(req.currentUser, listing)) {
      return res.status(403).json({
        error:
          "Solo el vendedor dueño del lote o el administrador puede subir la prueba de video.",
      });
    }

    const bucket = (process.env.WASABI_BUCKET || "").trim();
    if (!bucket || !process.env.WASABI_ACCESS_KEY_ID || !process.env.WASABI_SECRET_ACCESS_KEY) {
      return res.status(503).json({
        error: "Almacenamiento Wasabi S3 no configurado en el servidor.",
      });
    }

    const serverSha256 = sha256Hex(file.buffer);
    const clientSha256 = String(req.body?.clientSha256 || "")
      .trim()
      .toLowerCase();

    if (clientSha256 && clientSha256 !== serverSha256) {
      return res.status(409).json({
        error:
          "Discrepancia de integridad SHA-256 entre el clip enviado y el recibido. Reintenta la subida.",
        clientSha256,
        serverSha256,
      });
    }

    const ext = baseMime === "video/mp4" ? "mp4" : baseMime === "video/quicktime" ? "mov" : "webm";
    const key = `live-proofs/listing-${listingId}/${Date.now()}-${serverSha256.slice(0, 12)}.${ext}`;

    const wonOffsetSeconds = Math.max(
      0,
      Math.floor(Number(req.body?.wonOffsetSeconds) || 0)
    );
    const winnerId = parsePositiveInt(req.body?.winnerId) || listing.winner_user_id || null;
    const winningBidAmount =
      req.body?.winningBidAmount !== undefined && req.body?.winningBidAmount !== ""
        ? Number(req.body.winningBidAmount)
        : Number(listing.winning_bid || listing.price || 0);
    const currency = String(
      req.body?.currency || listing.currency_code || "USD"
    ).toUpperCase();
    const liveSessionId = String(req.body?.liveSessionId || `live-${listingId}`).trim();
    const rawClosedAt = req.body?.closedAtUtc;
    const closedAtUtc =
      rawClosedAt && !Number.isNaN(Date.parse(rawClosedAt))
        ? new Date(rawClosedAt).toISOString()
        : new Date().toISOString();

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: file.buffer,
        ContentType: baseMime,
        Metadata: {
          sha256: serverSha256,
          listing_id: String(listingId),
          winner_id: winnerId ? String(winnerId) : "",
          won_offset_seconds: String(wonOffsetSeconds),
          closed_at_utc: closedAtUtc,
        },
      })
    );

    const { rows: updatedRows } = await client.query(
      `UPDATE public.listings
       SET live_proof_video_key = $1,
           live_proof_sha256 = $2,
           live_proof_won_offset_seconds = $3,
           live_proof_session_id = $4,
           live_proof_closed_at_utc = $5::timestamptz,
           live_proof_size_bytes = $6,
           live_proof_mime_type = $7
       WHERE id = $8
       RETURNING *`,
      [
        key,
        serverSha256,
        wonOffsetSeconds,
        liveSessionId,
        closedAtUtc,
        file.buffer.length,
        baseMime,
        listingId,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (event_type, actor, country_code, detail)
       VALUES ($1, $2, $3, $4)`,
      [
        "LIVE_PROOF_CLIP_UPLOADED",
        req.currentUser?.email || "system",
        listing.country_code || "GT",
        `Clip SHA-256 ${serverSha256.slice(0, 16)}... subido para lote #${listingId} (${file.buffer.length} bytes, offset=${wonOffsetSeconds}s, IP=${getClientIp(req) || "N/D"}).`,
      ]
    ).catch(() => {});

    return res.status(201).json({
      ok: true,
      listingId,
      key,
      sha256: serverSha256,
      wonOffsetSeconds,
      winningBidAmount,
      currency,
      closedAtUtc,
      sizeBytes: file.buffer.length,
      mimeType: baseMime,
      listing: updatedRows[0] || null,
    });
  } catch (err) {
    return res.status(500).json({
      error: `Error subiendo prueba de video Live: ${err.message}`,
    });
  } finally {
    client.release();
  }
});

// 2. Obtener URL prefirmada temporal + estado de integridad del clip
router.get("/api/live/proof-clip/:listingId/url", async (req, res) => {
  try {
    const listingId = parsePositiveInt(req.params.listingId);
    if (!listingId) {
      return res.status(400).json({ error: "listingId inválido." });
    }

    const { rows } = await pool.query(
      `SELECT l.*, u.full_name AS winner_name, u.email AS winner_email
       FROM public.listings l
       LEFT JOIN public.users u ON u.id = l.winner_user_id
       WHERE l.id = $1
       LIMIT 1`,
      [listingId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: "Lote no encontrado." });
    }

    const listing = rows[0];
    if (!canReadProof(req.currentUser, listing)) {
      return res.status(403).json({
        error: "No autorizado para ver la prueba de video de este lote.",
      });
    }

    const key = listing.live_proof_video_key;
    if (!key) {
      return res.status(404).json({
        error: "Este lote todavía no tiene una prueba de video registrada.",
      });
    }

    const bucket = (process.env.WASABI_BUCKET || "").trim();
    if (!bucket) {
      return res.status(503).json({ error: "WASABI_BUCKET no configurado." });
    }

    let objectIntegrityMatch = null;
    try {
      const head = await s3.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key })
      );
      const storedMetaSha = String(head?.Metadata?.sha256 || "").toLowerCase();
      if (storedMetaSha && listing.live_proof_sha256) {
        objectIntegrityMatch =
          storedMetaSha === String(listing.live_proof_sha256).toLowerCase();
      }
    } catch {
      objectIntegrityMatch = null;
    }

    const signedUrl = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: presignTtlSeconds }
    );

    return res.json({
      ok: true,
      listingId,
      url: signedUrl,
      signedUrl,
      expiresInSeconds: presignTtlSeconds,
      wonOffsetSeconds: Number(listing.live_proof_won_offset_seconds || 0),
      integrity: {
        sha256: listing.live_proof_sha256 || "",
        objectIntegrityMatch,
      },
      proof: {
        key,
        sessionId: listing.live_proof_session_id || null,
        closedAtUtc: listing.live_proof_closed_at_utc || null,
        sizeBytes: listing.live_proof_size_bytes || null,
        mimeType: listing.live_proof_mime_type || null,
        winningBidAmount: listing.winning_bid ?? listing.price ?? null,
        currency: listing.currency_code || "USD",
        winnerLabel: listing.winner_name || listing.winner_email || null,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 3. Descargar certificado criptográfico firmado HMAC-SHA256 del lote
router.get("/api/live/proof-clip/:listingId/certificate", async (req, res) => {
  try {
    const listingId = parsePositiveInt(req.params.listingId);
    if (!listingId) {
      return res.status(400).json({ error: "listingId inválido." });
    }

    const { rows } = await pool.query(
      `SELECT l.*,
              s.email AS seller_email, s.full_name AS seller_name,
              w.email AS winner_email, w.full_name AS winner_name
       FROM public.listings l
       LEFT JOIN public.users s ON s.id = l.seller_user_id
       LEFT JOIN public.users w ON w.id = l.winner_user_id
       WHERE l.id = $1
       LIMIT 1`,
      [listingId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: "Lote no encontrado." });
    }

    const listing = rows[0];
    if (!canReadProof(req.currentUser, listing)) {
      return res.status(403).json({
        error: "No autorizado para descargar el certificado de este lote.",
      });
    }

    if (!listing.live_proof_sha256) {
      return res.status(404).json({
        error: "Este lote no tiene un clip SHA-256 registrado.",
      });
    }

    const payload = {
      platform: "SubastaLatam",
      certificateVersion: "1.0",
      listingId: listing.id,
      itemCode: listing.item_code || `LOTE-${listing.id}`,
      title: listing.title,
      countryCode: listing.country_code,
      currency: listing.currency_code,
      winningBidAmount: listing.winning_bid ?? listing.price,
      sellerEmail: listing.seller_email || null,
      winnerEmail: listing.winner_email || null,
      videoObjectKey: listing.live_proof_video_key,
      videoSha256: listing.live_proof_sha256,
      wonOffsetSeconds: Number(listing.live_proof_won_offset_seconds || 0),
      liveSessionId: listing.live_proof_session_id || null,
      closedAtUtc: listing.live_proof_closed_at_utc || null,
      issuedAtUtc: new Date().toISOString(),
    };

    const hmacSignature = signCertificatePayload(payload);

    return res.json({
      payload,
      signatureAlgorithm: hmacSignature ? "HMAC-SHA256" : "UNSIGNED_NO_SECRET",
      signature: hmacSignature,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 4. Verificar autenticidad de un certificado descargado
router.post("/api/live/proof-clip/verify-certificate", async (req, res) => {
  try {
    const { payload, signature } = req.body || {};
    if (!payload || typeof payload !== "object" || !signature) {
      return res.status(400).json({
        valid: false,
        error: "Envía payload y signature del certificado JSON.",
      });
    }

    const expected = signCertificatePayload(payload);
    if (!expected) {
      return res.status(503).json({
        valid: false,
        error: "PROOF_CERT_SECRET no configurado en el servidor.",
      });
    }

    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(String(signature).trim(), "hex");
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

    return res.json({
      valid,
      listingId: payload.listingId || null,
      videoSha256: payload.videoSha256 || null,
    });
  } catch (err) {
    return res.status(400).json({ valid: false, error: err.message });
  }
});

export default router;
