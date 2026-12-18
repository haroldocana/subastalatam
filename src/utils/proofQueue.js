import { uploadProofClipWithRetry } from "./uploadProofClip.js";

const DB_NAME = "subastalatam_proof_queue_db";
const STORE_NAME = "pending_proofs";
const DB_VERSION = 1;

function openQueueDb() {
  return new Promise((resolve, reject) => {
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

export async function enqueueProofClip(item) {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.add({
      ...item,
      attempts: 0,
      createdAt: new Date().toISOString(),
      lastError: null,
    });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listPendingProofs() {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function removePendingProof(queueId) {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const req = tx.objectStore(STORE_NAME).delete(queueId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function markProofAttemptError(queueId, attempts, lastError) {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(queueId);

    getReq.onsuccess = () => {
      const current = getReq.result;
      if (!current) return resolve();
      current.attempts = attempts;
      current.lastError = String(lastError || "Error desconocido");
      store.put(current);
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
    });
    return { queued: true, queueId, error: err.message };
  }
}

/**
 * Drena la cola pendiente cuando vuelve la conexión.
 */
export async function flushProofQueue({ headers = {}, onItemUploaded } = {}) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { uploaded: 0, remaining: (await listPendingProofs()).length };
  }

  const pending = await listPendingProofs();
  let uploaded = 0;

  for (const item of pending) {
    try {
      const result = await uploadProofClipWithRetry({
        blob: item.blob,
        listingId: item.listingId,
        winnerId: item.winnerId,
        winningBidAmount: item.winningBidAmount,
        currency: item.currency,
        liveSessionId: item.liveSessionId,
        wonOffsetSeconds: item.wonOffsetSeconds,
        headers,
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

  const remaining = (await listPendingProofs()).length;
  return { uploaded, remaining };
}
