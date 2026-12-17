import "dotenv/config";
import express from "express";
import cors from "cors";
import pg from "pg";

const { Pool } = pg;
const app = express();

const PORT = process.env.PORT || 4000;
const PAYPAL_API_BASE =
  process.env.PAYPAL_ENV === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("render.com")
    ? { rejectUnauthorized: false }
    : false,
});

app.use(
  cors({
    origin: process.env.FRONTEND_URL || "*",
  })
);
app.use(express.json());

async function writeLog({ eventType, actor, countryCode = "GT", detail }) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (event_type, actor, country_code, detail)
       VALUES ($1, $2, $3, $4)`,
      [eventType, actor, countryCode, detail]
    );
  } catch (err) {
    console.error("Error guardando bitácora:", err.message);
  }
}

async function getPayPalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("Faltan PAYPAL_CLIENT_ID o PAYPAL_CLIENT_SECRET.");
  }

  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(`${PAYPAL_API_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Error de autenticación PayPal: ${errText}`);
  }

  const data = await res.json();
  return data.access_token;
}

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, service: "subastalatam-api" });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/api/subscriptions/create", async (req, res) => {
  try {
    const { email, fullName, countryCode = "GT", planCode = "SELLER_BASIC" } = req.body;

    if (!email || !fullName) {
      return res.status(400).json({ error: "email y fullName son obligatorios." });
    }

    const planResult = await pool.query(
      `SELECT code, name, paypal_plan_id FROM subscription_plans WHERE code = $1`,
      [planCode]
    );

    if (planResult.rowCount === 0) {
      return res.status(404).json({ error: "Plan de suscripción no encontrado." });
    }

    const plan = planResult.rows[0];

    const userResult = await pool.query(
      `INSERT INTO users (email, full_name, country_code, role)
       VALUES ($1, $2, $3, 'SELLER_PENDING')
       ON CONFLICT (email)
       DO UPDATE SET full_name = EXCLUDED.full_name, country_code = EXCLUDED.country_code
       RETURNING id, email, full_name, country_code, role`,
      [email.trim().toLowerCase(), fullName.trim(), countryCode]
    );
    const user = userResult.rows[0];

    const accessToken = await getPayPalAccessToken();
    const frontendUrl = process.env.FRONTEND_URL || "https://subastalatam.onrender.com";

    const ppRes = await fetch(`${PAYPAL_API_BASE}/v1/billing/subscriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        plan_id: plan.paypal_plan_id,
        custom_id: String(user.id),
        subscriber: {
          name: { given_name: user.full_name },
          email_address: user.email,
        },
        application_context: {
          brand_name: "SubastaLatam",
          user_action: "SUBSCRIBE_NOW",
          return_url: `${frontendUrl}?subscription=success`,
          cancel_url: `${frontendUrl}?subscription=cancel`,
        },
      }),
    });

    if (!ppRes.ok) {
      const errText = await ppRes.text();
      return res.status(502).json({ error: `PayPal rechazó la suscripción: ${errText}` });
    }

    const ppSub = await ppRes.json();
    const approveLink = ppSub.links?.find((l) => l.rel === "approve")?.href;

    await pool.query(
      `INSERT INTO subscriptions (user_id, plan_code, paypal_subscription_id, status)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (paypal_subscription_id)
       DO UPDATE SET status = EXCLUDED.status, updated_at = CURRENT_TIMESTAMP`,
      [user.id, plan.code, ppSub.id, ppSub.status || "APPROVAL_PENDING"]
    );

    await writeLog({
      eventType: "SUSCRIPCION_INICIADA",
      actor: user.email,
      countryCode: user.country_code,
      detail: `Suscripción ${ppSub.id} creada para plan ${plan.code}.`,
    });

    return res.json({
      subscriptionId: ppSub.id,
      status: ppSub.status,
      approveUrl: approveLink,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/me/can-auction", async (req, res) => {
  try {
    const email = (req.query.email || "").toString().trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ canCreateAuction: false, reason: "Falta email." });
    }

    const result = await pool.query(
      `SELECT s.status, s.plan_code, s.current_period_end, p.max_active_auctions, p.allows_live
       FROM users u
       JOIN subscriptions s ON s.user_id = u.id
       JOIN subscription_plans p ON p.code = s.plan_code
       WHERE u.email = $1
       ORDER BY s.updated_at DESC
       LIMIT 1`,
      [email]
    );

    if (result.rowCount === 0) {
      return res.json({
        canCreateAuction: false,
        status: "NONE",
        reason: "No tienes una suscripción activa para crear subastas.",
      });
    }

    const sub = result.rows[0];
    const isActive = sub.status === "ACTIVE";

    return res.json({
      canCreateAuction: isActive,
      status: sub.status,
      planCode: sub.plan_code,
      maxActiveAuctions: sub.max_active_auctions,
      allowsLive: isActive && sub.allows_live,
      currentPeriodEnd: sub.current_period_end,
    });
  } catch (err) {
    return res.status(500).json({ canCreateAuction: false, error: err.message });
  }
});

app.post("/api/webhooks/paypal", async (req, res) => {
  try {
    const event = req.body;
    const eventType = event?.event_type || "";
    const resource = event?.resource || {};
    const subId = resource.id || resource.billing_agreement_id;

    if (subId) {
      let mappedStatus = null;
      if (
        eventType === "BILLING.SUBSCRIPTION.ACTIVATED" ||
        eventType === "PAYMENT.SALE.COMPLETED"
      ) {
        mappedStatus = "ACTIVE";
      } else if (eventType === "BILLING.SUBSCRIPTION.SUSPENDED") {
        mappedStatus = "SUSPENDED";
      } else if (
        eventType === "BILLING.SUBSCRIPTION.CANCELLED" ||
        eventType === "BILLING.SUBSCRIPTION.EXPIRED"
      ) {
        mappedStatus = "CANCELLED";
      }

      if (mappedStatus) {
        const nextPeriodEnd = resource.billing_info?.next_billing_time || null;
        await pool.query(
          `UPDATE subscriptions
           SET status = $1,
               current_period_end = COALESCE($2::timestamp, current_period_end),
               updated_at = CURRENT_TIMESTAMP
           WHERE paypal_subscription_id = $3`,
          [mappedStatus, nextPeriodEnd, subId]
        );

        await writeLog({
          eventType: `PAYPAL_${eventType}`,
          actor: resource.subscriber?.email_address || "PayPal Webhook",
          detail: `Suscripción ${subId} actualizada a ${mappedStatus}.`,
        });
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`SubastaLatam API escuchando en puerto ${PORT}`);
});
