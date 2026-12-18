import { uploadProofClipWithRetry } from "./uploadProofClip.js";

const DB_NAME = "subastalatam_proof_queue_db";
const STORE_NAME = "pending_proofs";
const DB_VERSION = 1;
const MAX_QUEUE_ATTEMPTS = 8;

let activeFlushPromise = null;

function openQueueDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      return reject(new Error("IndexedDB no está disponible en este navegador."));
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: "queueId",
          autoIncrement: true,
        });
        store.createIndex("by_listing", "listingId", { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function sanitizeHeaders(headers = {}) {
  const clean = {};
  for (const key of ["x-user-id", "x-user-email"]) {
    const val = headers?.[key] ?? headers?.[key.toUpperCase()];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      clean[key] = String(val).trim();
    }
  }
  return clean;
}

export async function enqueueProofClip(item) {
  if (!item?.blob) {
    throw new Error("No se puede encolar una prueba sin blob de video.");
  }

  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.add({
        ...item,
        headers: sanitizeHeaders(item.headers),
        attempts: 0,
        status: "PENDING",
        createdAt: new Date().toISOString(),
        lastError: null,
      });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function listPendingProofs() {
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function removePendingProof(queueId) {
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).delete(queueId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function markProofAttemptError(queueId, attempts, lastError) {
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(queueId);

      getReq.onsuccess = () => {
        const current = getReq.result;
        if (!current) return;
        current.attempts = attempts;
        current.lastError = String(lastError || "Error desconocido");
        current.status =
          attempts >= MAX_QUEUE_ATTEMPTS ? "FAILED_MAX_ATTEMPTS" : "PENDING";
        store.put(current);
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Intenta subir primero y, si falla por red/servidor, lo encola en IndexedDB.
 */
export async function submitOrQueueProofClip(payload) {
  try {
    const response = await uploadProofClipWithRetry(payload);
    return { queued: false, response };
  } catch (err) {
    const queueId = await enqueueProofClip({
      blob: payload.blob,
      listingId: payload.listingId,
      winnerId: payload.winnerId ?? null,
      winningBidAmount: payload.winningBidAmount ?? null,
      currency: payload.currency || "USD",
      liveSessionId: payload.liveSessionId || null,
      wonOffsetSeconds: payload.wonOffsetSeconds ?? 0,
      headers: payload.headers || {},
    });
    return { queued: true, queueId, error: err.message };
  }
}

async function runFlush({ headers = {}, onItemUploaded } = {}) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const pendingOffline = await listPendingProofs();
    return {
      uploaded: 0,
      remaining: pendingOffline.filter((x) => x.status !== "FAILED_MAX_ATTEMPTS").length,
      failed: pendingOffline.filter((x) => x.status === "FAILED_MAX_ATTEMPTS").length,
    };
  }

  const pending = await listPendingProofs();
  let uploaded = 0;
  const overrideHeaders = sanitizeHeaders(headers);

  for (const item of pending) {
    if ((item.attempts || 0) >= MAX_QUEUE_ATTEMPTS) {
      continue;
    }

    const mergedHeaders = {
      ...sanitizeHeaders(item.headers),
      ...overrideHeaders,
    };

    try {
      const result = await uploadProofClipWithRetry({
        blob: item.blob,
        listingId: item.listingId,
        winnerId: item.winnerId,
        winningBidAmount: item.winningBidAmount,
        currency: item.currency,
        liveSessionId: item.liveSessionId,
        wonOffsetSeconds: item.wonOffsetSeconds,
        headers: mergedHeaders,
        maxRetries: 2,
      });
      await removePendingProof(item.queueId);
      uploaded += 1;
      onItemUploaded?.(item, result);
    } catch (err) {
      await markProofAttemptError(
        item.queueId,
        (item.attempts || 0) + 1,
        err.message
      );
    }
  }

  const after = await listPendingProofs();
  const failed = after.filter((x) => x.status === "FAILED_MAX_ATTEMPTS").length;
  const remaining = after.length - failed;
  return { uploaded, remaining, failed };
}

/**
 * Drena la cola pendiente cuando vuelve la conexión (evita ejecuciones paralelas).
 */
export async function flushProofQueue(options = {}) {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }
  activeFlushPromise = runFlush(options).finally(() => {
    activeFlushPromise = null;
  });
  return activeFlushPromise;
}
