// server.js — corrected and cleaned version

import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import nodemailer from "nodemailer";
import fetch from "node-fetch";
import cron from "node-cron";
import dotenv from "dotenv";
import rateLimit from "express-rate-limit";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// --- API Keys ---
const API_KEYS = (process.env.API_KEY_LIST || "")
  .split(",")
  .map((k) => k.trim())
  .filter(Boolean);
if (API_KEYS.length === 0) {
  console.warn("[SilentWatch] Warning: API_KEY_LIST is empty or not set. Requests will be rejected.");
}
console.log("[SilentWatch] Allowed API Keys:", API_KEYS);

// Developer email map: env example -> "key1:dev1@example.com,key2:dev2@example.com"
const DEV_EMAIL_MAP = (process.env.DEVELOPER_EMAIL_MAP || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .reduce((map, pair) => {
    const [k, email] = pair.split(":").map((p) => p && p.trim());
    if (k && email) map[k] = email;
    return map;
  }, {});

function getDeveloperEmail(apiKey) {
  return DEV_EMAIL_MAP[apiKey] || process.env.EMAIL_TO || null;
}

// --- MongoDB ---
mongoose
  .connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/silentwatch")
  .then(() => console.log("[SilentWatch] MongoDB connected"))
  .catch((err) => {
    console.error("[SilentWatch] MongoDB connection error:", err);
    // don't exit — allow local dev without DB if desired
  });

// --- Schema + TTL ---
const logSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now },
  event: Object,
  silentFailure: { type: Boolean, default: false },
  apiKey: String, // which website/user sent this log
});

const retentionDays = parseInt(process.env.LOG_RETENTION_DAYS || "30", 10);
if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
  console.warn("[SilentWatch] Invalid LOG_RETENTION_DAYS, defaulting to 30");
}
logSchema.index({ timestamp: 1 }, { expireAfterSeconds: (retentionDays || 30) * 86400 });

const Log = mongoose.model("Log", logSchema);

// --- Middleware ---
app.use(cors());
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
});
app.use(limiter);

// --- Alerts: email transporter & helper (moved before routes) ---
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: Number(process.env.SMTP_PORT) || 465,
  secure: (process.env.SMTP_SECURE === "true") || (Number(process.env.SMTP_PORT) === 465),
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// sendEmailAlert helper
async function sendEmailAlert(subject, message, to) {
  const recipient = to || process.env.EMAIL_TO;
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS || !recipient) {
    console.warn("[SilentWatch] Email not sent: SMTP or recipient not configured.");
    return;
  }
  try {
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || process.env.SMTP_USER,
      to: recipient,
      subject,
      text: message,
    });
    console.log("[SilentWatch] Email alert sent to", recipient);
  } catch (err) {
    console.error("[SilentWatch] Email alert failed:", err && err.message ? err.message : err);
  }
}

// --- API key check middleware ---
app.use((req, res, next) => {
  const apiKey = req.headers["x-api-key"];
  if (!API_KEYS.length) {
    // If no API keys configured, reject for safety.
    return res.status(403).json({ error: "Forbidden: No API keys configured on server" });
  }
  if (!API_KEYS.includes(apiKey)) {
    return res.status(403).json({ error: "Forbidden: Invalid API Key" });
  }
  req.apiKey = apiKey;
  next();
});

// --- Routes ---
app.post("/log", async (req, res) => {
  try {
    const payload = { ...req.body, apiKey: req.apiKey };
    const log = new Log(payload);
    await log.save();
    console.log("[SilentWatch Backend] Received log:", JSON.stringify(req.body, null, 2));

    // If it's a silent failure or a script error, send email immediately
    const event = req.body.event || {};
    const isFailure = !!(event.silentFailure || event.failureType || event.type === "uiError");
    if (isFailure) {
      const subject = `🚨 SilentWatch Alert: ${event.failureType || event.errorType || "UI Failure"}`;

      // --- added code ---
      const message = [
        `A UI failure was detected for API key: ${req.apiKey}`,
        `Timestamp: ${new Date().toISOString()}`,
        `Type: ${event.failureType || event.errorType || event.type || "Unknown"}`,
        `Description: ${event.description || event.details || "No description provided"}`,
        "",
        "Full event payload:",
        JSON.stringify(event, null, 2),
      ].join("\n");
      const devEmail = getDeveloperEmail(req.apiKey);
      await sendEmailAlert(subject, message, devEmail);
      // --- end added code ---
    }

    res.json({ status: "ok" });
  } catch (err) {
    console.error("Error saving log or sending email:", err);
    res.status(500).json({ status: "error" });
  }
});

// Fetch recent logs (optional: filter by API key)
app.get("/logs", async (req, res) => {
  try {
    const logs = await Log.find({ apiKey: req.apiKey }).sort({ timestamp: -1 }).limit(100);
    res.json(logs);
  } catch (err) {
    console.error("Error fetching logs:", err);
    res.status(500).json({ error: "Failed to fetch logs" });
  }
});

// Stats per website/user
app.get("/stats", async (req, res) => {
  try {
    const since = new Date(Date.now() - 5 * 60 * 1000);
    const total = await Log.countDocuments({ timestamp: { $gte: since }, apiKey: req.apiKey });
    const failures = await Log.countDocuments({
      timestamp: { $gte: since },
      "event.silentFailure": true,
      apiKey: req.apiKey,
    });
    res.json({
      total,
      failures,
      failureRate: total ? (failures / total) * 100 : 0,
    });
  } catch (err) {
    console.error("Error fetching stats:", err);
    res.status(500).json({ error: "Failed to fetch stats" });
  }
});

// --- Alerts ---
// Slack helper (keeps as-is)
async function sendSlackAlert(message) {
  if (!process.env.SLACK_WEBHOOK) return;
  try {
    await fetch(process.env.SLACK_WEBHOOK, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: message }),
    });
  } catch (err) {
    console.error("Slack alert failed:", err);
  }
}

// --- Cron Job ---
cron.schedule("*/5 * * * *", async () => {
  console.log(`[${new Date().toISOString()}] [SilentWatch] Cron job started`);
  try {
    for (const apiKey of API_KEYS) {
      const since = new Date(Date.now() - 5 * 60 * 1000);
      const total = await Log.countDocuments({ timestamp: { $gte: since }, apiKey });
      const failures = await Log.countDocuments({
        timestamp: { $gte: since },
        "event.silentFailure": true,
        apiKey,
      });
      const failureRate = total ? (failures / total) * 100 : 0;

      console.log(
        `[${new Date().toISOString()}] API_KEY: ${apiKey} | Total: ${total}, Failures: ${failures}, Rate: ${failureRate.toFixed(
          2
        )}%`
      );

      const threshold = Number(process.env.FAILURE_RATE_THRESHOLD || 20);
      if (failureRate > threshold) {
        const alertMsg = `🚨 High Silent Failures for API_KEY ${apiKey}: ${failureRate.toFixed(2)}% in last 5 minutes.`;
        console.log(alertMsg);
        await sendSlackAlert(alertMsg);
        // send aggregated alert to developer email for this apiKey (or fallback)
        await sendEmailAlert("SilentWatch Alert", alertMsg, getDeveloperEmail(apiKey));
      }
    }
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Cron job error:`, err);
  }
});

// --- Start Server ---
app.listen(PORT, "0.0.0.0", () => {
  console.log(`[SilentWatch Backend] Running on http://0.0.0.0:${PORT}`);
  console.log(`[SilentWatch Backend] Log retention: ${retentionDays} days`);
});

