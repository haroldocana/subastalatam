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
  Math.max(1, Number(process.env.PROOF_CLIP_MAX_MB) || 150)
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
      : undefined,
});

const s3 = new S3Client({
  region: process.env.WASABI_REGION || "us-central-1",
  endpoint:
    process.env.WASABI_ENDPOINT || "https://s3.us-central-1.wasabisys.com",
  credentials: {
    accessKeyId: process.env.WASABI_ACCESS_KEY_ID,
    secretAccessKey: process.env.WASABI_SECRET_ACCESS_KEY,
  },
  forcePathStyle: true,
});

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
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
  return req.socket?.remoteAddress || null;
}

function canAccessProof(user, listing) {
  if (!user || !listing) return false;
  if (user.role_type === "ADMIN") return true;
  const uid = Number(user.id);
  return (
    Number(listing.seller_user_id) === uid ||
    Number(listing.winner_user_id) === uid
  );
}

function handleClipUpload(req, res, next) {
  upload.single("clip")(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: `El clip excede el límite permitido de ${maxClipMb} MB.`,
      });
    }
    return res.status(400).json({ error: err.message || "Error al procesar el clip." });
  });
}

// 1. Subir clip ganador + SHA-256 + metadata
router.post("/api/live/proof-clip", handleClipUpload, async (req, res) => {
  const client = await pool.connect();
  try {
    const file = req.file;
    if (!file || !file.buffer?.length) {
      return res
        .status(400)
        .json({ error: "Falta el archivo de video (campo clip)." });
    }

    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return res
        .status(415)
        .json({ error: "Formato de video no permitido (usa webm, mp4 o mov)." });
    }

    const listingId = Number(req.body.listingId);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: "listingId inválido." });
    }

    const { rows: listingRows } = await client.query(
      "SELECT id, seller_user_id, winner_user_id FROM public.listings WHERE id = $1",
      [listingId]
    );
    if (listingRows.length === 0) {
      return res.status(404).json({ error: "La subasta (listing) no existe." });
    }
    if (!canAccessProof(req.currentUser, listingRows[0])) {
      return res
        .status(403)
        .json({ error: "No autorizado para subir prueba de este lote." });
    }

    const {
      winnerId,
      winningBidAmount,
      currency = "USD",
      liveSessionId,
      wonOffsetSeconds = 0,
      clientSha256,
    } = req.body;

    const offsetSec = Math.max(0, Math.floor(Number(wonOffsetSeconds) || 0));
    const closedAtUtc = new Date().toISOString();
    const serverSha256 = sha256Hex(file.buffer);
    const hashMismatch =
      typeof clientSha256 === "string" &&
      clientSha256.trim().length > 0 &&
      clientSha256.trim().toLowerCase() !== serverSha256;

    const bucket = process.env.WASABI_BUCKET || "subastalatam-live-vods";
    const ext = file.mimetype?.includes("mp4")
      ? "mp4"
      : file.mimetype?.includes("quicktime")
      ? "mov"
      : "webm";
    const key = `live-proofs/${listingId}/${Date.now()}-${serverSha256.slice(0, 12)}.${ext}`;

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
        Metadata: {
          "listing-id": String(listingId),
          "winner-id": String(winnerId || ""),
          "won-offset-seconds": String(offsetSec),
          "closed-at-utc": closedAtUtc,
          sha256: serverSha256,
        },
      })
    );

    const clientIp = getClientIp(req);
    const userAgent = req.headers["user-agent"] || null;
    const normalizedCurrency = String(currency || "USD").trim().toUpperCase();

    await client.query("BEGIN");

    const { rows } = await client.query(
      `INSERT INTO public.live_win_proofs (
         listing_id, bucket, object_key, won_offset_seconds,
         sha256_hex, file_size_bytes, mime_type,
         winner_id, winning_bid_amount, currency, live_session_id,
         closed_at_utc, client_user_agent, client_ip
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (listing_id) DO UPDATE SET
         bucket = EXCLUDED.bucket,
         object_key = EXCLUDED.object_key,
         won_offset_seconds = EXCLUDED.won_offset_seconds,
         sha256_hex = EXCLUDED.sha256_hex,
         file_size_bytes = EXCLUDED.file_size_bytes,
         mime_type = EXCLUDED.mime_type,
         winner_id = COALESCE(EXCLUDED.winner_id, public.live_win_proofs.winner_id),
         winning_bid_amount = COALESCE(EXCLUDED.winning_bid_amount, public.live_win_proofs.winning_bid_amount),
         currency = COALESCE(EXCLUDED.currency, public.live_win_proofs.currency),
         live_session_id = COALESCE(EXCLUDED.live_session_id, public.live_win_proofs.live_session_id),
         closed_at_utc = EXCLUDED.closed_at_utc,
         client_user_agent = EXCLUDED.client_user_agent,
         client_ip = EXCLUDED.client_ip
       RETURNING id, listing_id, sha256_hex, won_offset_seconds, closed_at_utc`,
      [
        listingId,
        bucket,
        key,
        offsetSec,
        serverSha256,
        file.size,
        file.mimetype,
        winnerId || null,
        winningBidAmount ? Number(winningBidAmount) : null,
        normalizedCurrency,
        liveSessionId || null,
        closedAtUtc,
        userAgent,
        clientIp,
      ]
    );

    await client.query(
      `UPDATE public.listings
       SET won_recording_bucket = $1,
           won_recording_key = $2,
           won_offset_seconds = $3,
           won_proof_sha256 = $4
       WHERE id = $5`,
      [bucket, key, offsetSec, serverSha256, listingId]
    );

    await client.query("COMMIT");

    return res.status(201).json({
      ok: true,
      proof: rows[0],
      integrity: {
        algorithm: "SHA-256",
        sha256: serverSha256,
        hashMismatch,
      },
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error en POST /api/live/proof-clip:", err);
    return res
      .status(500)
      .json({ error: "No se pudo guardar la prueba de subasta." });
  } finally {
    client.release();
  }
});

// 2. Obtener URL firmada + verificación de integridad
router.get("/api/live/proof-clip/:listingId/url", async (req, res) => {
  try {
    const listingId = Number(req.params.listingId);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: "listingId inválido." });
    }

    const { rows } = await pool.query(
      `SELECT
         l.id AS listing_id,
         l.seller_user_id,
         l.winner_user_id,
         COALESCE(p.bucket, l.won_recording_bucket) AS bucket,
         COALESCE(p.object_key, l.won_recording_key) AS object_key,
         COALESCE(p.won_offset_seconds, l.won_offset_seconds, 0) AS won_offset_seconds,
         COALESCE(p.sha256_hex, l.won_proof_sha256) AS sha256_hex,
         p.file_size_bytes,
         p.mime_type,
         p.winner_id,
         p.winning_bid_amount,
         p.currency,
         p.live_session_id,
         p.closed_at_utc
       FROM public.listings l
       LEFT JOIN public.live_win_proofs p ON p.listing_id = l.id
       WHERE l.id = $1
       LIMIT 1`,
      [listingId]
    );

    const proof = rows[0];
    if (!proof) {
      return res.status(404).json({ error: "La subasta (listing) no existe." });
    }

    if (!canAccessProof(req.currentUser, proof)) {
      return res
        .status(403)
        .json({ error: "No autorizado para ver esta prueba." });
    }

    if (!proof.bucket || !proof.object_key) {
      return res
        .status(404)
        .json({ error: "No existe prueba de video para esta subasta." });
    }

    const signedUrl = await getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: proof.bucket,
        Key: proof.object_key,
        ResponseContentType: proof.mime_type || "video/webm",
      }),
      { expiresIn: presignTtlSeconds }
    );

    let objectIntegrityMatch = null;
    try {
      const head = await s3.send(
        new HeadObjectCommand({
          Bucket: proof.bucket,
          Key: proof.object_key,
        })
      );
      const wasabiSha = head.Metadata?.sha256?.toLowerCase() || null;
      const dbSha = proof.sha256_hex?.trim().toLowerCase() || null;
      if (wasabiSha && dbSha) {
        objectIntegrityMatch = wasabiSha === dbSha;
      }
    } catch {
      objectIntegrityMatch = null;
    }

    const offsetSeconds = Math.max(0, Number(proof.won_offset_seconds) || 0);

    return res.json({
      ok: true,
      listingId: proof.listing_id,
      url: signedUrl,
      playbackUrl: `${signedUrl}#t=${offsetSeconds}`,
      expiresInSeconds: presignTtlSeconds,
      wonOffsetSeconds: offsetSeconds,
      proof: {
        winnerId: proof.winner_id,
        winningBidAmount: proof.winning_bid_amount,
        currency: proof.currency || "USD",
        liveSessionId: proof.live_session_id,
        closedAtUtc: proof.closed_at_utc,
        mimeType: proof.mime_type || "video/webm",
        fileSizeBytes: proof.file_size_bytes
          ? Number(proof.file_size_bytes)
          : null,
      },
      integrity: {
        algorithm: "SHA-256",
        sha256: proof.sha256_hex,
        objectIntegrityMatch,
      },
    });
  } catch (err) {
    console.error("Error en GET /api/live/proof-clip/:listingId/url:", err);
    return res
      .status(500)
      .json({ error: "No se pudo generar la URL de prueba." });
  }
});

// 3. Certificado auditable de prueba para disputas y mediación
router.get("/api/live/proof-clip/:listingId/certificate", async (req, res) => {
  try {
    const listingId = Number(req.params.listingId);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: "listingId inválido." });
    }

    const { rows } = await pool.query(
      `SELECT
         l.id AS listing_id,
         l.item_code,
         l.title AS listing_title,
         l.seller_user_id,
         l.winner_user_id,
         l.currency_code AS listing_currency,
         COALESCE(p.bucket, l.won_recording_bucket) AS bucket,
         COALESCE(p.object_key, l.won_recording_key) AS object_key,
         COALESCE(p.won_offset_seconds, l.won_offset_seconds, 0) AS won_offset_seconds,
         COALESCE(p.sha256_hex, l.won_proof_sha256) AS sha256_hex,
         p.id AS proof_id,
         p.file_size_bytes,
         p.mime_type,
         p.winner_id,
         p.winning_bid_amount,
         p.currency,
         p.live_session_id,
         p.closed_at_utc,
         p.created_at AS recorded_at
       FROM public.listings l
       LEFT JOIN public.live_win_proofs p ON p.listing_id = l.id
       WHERE l.id = $1
       LIMIT 1`,
      [listingId]
    );

    const record = rows[0];
    if (!record) {
      return res.status(404).json({ error: "La subasta (listing) no existe." });
    }

    if (!canAccessProof(req.currentUser, record)) {
      return res
        .status(403)
        .json({ error: "No autorizado para emitir el certificado de esta prueba." });
    }

    if (!record.sha256_hex || !record.object_key) {
      return res
        .status(404)
        .json({ error: "Aún no existe prueba verificable para esta subasta." });
    }

    const certificate = {
      platform: "SubastaLatam",
      version: "1.0",
      issuedAtUtc: new Date().toISOString(),
      listing: {
        id: record.listing_id,
        itemCode: record.item_code || null,
        title: record.listing_title || null,
        sellerUserId: record.seller_user_id,
        winnerUserId: record.winner_user_id,
      },
      auctionResult: {
        winnerId:
          record.winner_id ||
          (record.winner_user_id ? String(record.winner_user_id) : null),
        winningBidAmount: record.winning_bid_amount,
        currency: record.currency || record.listing_currency || "USD",
        liveSessionId: record.live_session_id || null,
        wonOffsetSeconds: Math.max(0, Number(record.won_offset_seconds) || 0),
        closedAtUtc: record.closed_at_utc,
        recordedAt: record.recorded_at,
      },
      evidence: {
        proofId: record.proof_id || null,
        storageProvider: "Wasabi",
        bucket: record.bucket,
        objectKey: record.object_key,
        mimeType: record.mime_type || "video/webm",
        fileSizeBytes: record.file_size_bytes
          ? Number(record.file_size_bytes)
          : null,
        hashAlgorithm: "SHA-256",
        sha256Hex: record.sha256_hex,
      },
    };

    const signature = signCertificatePayload(certificate);

    return res.json({
      ok: true,
      certificate,
      signature: signature
        ? { algorithm: "HMAC-SHA256", value: signature }
        : null,
    });
  } catch (err) {
    console.error(
      "Error en GET /api/live/proof-clip/:listingId/certificate:",
      err
    );
    return res
      .status(500)
      .json({ error: "No se pudo generar el certificado de prueba." });
  }
});

export default router;
