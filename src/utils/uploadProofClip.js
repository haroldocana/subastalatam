async function computeBlobSha256(blob) {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function uploadProofClipWithRetry({
  blob,
  listingId,
  winnerId,
  winningBidAmount,
  currency = "USD",
  liveSessionId,
  wonOffsetSeconds,
  headers = {},
  maxRetries = 3,
}) {
  if (!blob) {
    throw new Error("No hay clip de video para subir.");
  }
  if (!listingId) {
    throw new Error("listingId es obligatorio para subir la prueba.");
  }

  const clientSha256 = await computeBlobSha256(blob);
  const ext = blob.type?.includes("mp4") ? "mp4" : "webm";

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const form = new FormData();
    form.append("clip", blob, `proof-${listingId}.${ext}`);
    form.append("listingId", String(listingId));
    if (winnerId != null) form.append("winnerId", String(winnerId));
    if (winningBidAmount != null) {
      form.append("winningBidAmount", String(winningBidAmount));
    }
    form.append("currency", currency);
    if (liveSessionId) form.append("liveSessionId", String(liveSessionId));
    form.append(
      "wonOffsetSeconds",
      String(Math.max(0, Math.floor(Number(wonOffsetSeconds) || 0)))
    );
    form.append("clientSha256", clientSha256);

    const res = await fetch("/api/live/proof-clip", {
      method: "POST",
      headers,
      body: form,
    });

    if (res.ok) {
      return res.json();
    }

    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `Error ${res.status} al subir prueba.`);
    }

    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }

  throw new Error("Se agotaron los reintentos para subir la prueba del Live.");
}
