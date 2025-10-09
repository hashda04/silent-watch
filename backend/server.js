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
const API_KEYS = process.env.API_KEY_LIST.split(",").map(k => k.trim());
console.log("[SilentWatch] Allowed API Keys:", API_KEYS);

// --- MongoDB ---
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("[SilentWatch] MongoDB connected"))
  .catch((err) => {
    console.error("[SilentWatch] MongoDB connection error:", err);
    process.exit(1);
  });

// --- Schema + TTL ---
const logSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now },
  event: Object,
  silentFailure: { type: Boolean, default: false },
  apiKey: String, // which website/user sent this log
});

const retentionDays = parseInt(process.env.LOG_RETENTION_DAYS || "30", 10);
logSchema.index({ timestamp: 1 }, { expireAfterSeconds: retentionDays * 86400 });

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

// API key check
app.use((req, res, next) => {
  const apiKey = req.headers["x-api-key"];
  if (!API_KEYS.includes(apiKey)) {
    return res.status(403).json({ error: "Forbidden: Invalid API Key" });
  }
  req.apiKey = apiKey;
  next();
});

// --- Routes ---
app.post("/log", async (req, res) => {
  try {
    const log = new Log({ ...req.body, apiKey: req.apiKey });
    await log.save();
    console.log("[SilentWatch] Log saved:", req.body);
    res.json({ status: "ok" });
  } catch (err) {
    console.error("Error saving log:", err);
    res.status(500).json({ status: "error" });
  }
});

// Fetch recent logs (optional: filter by API key)
app.get("/logs", async (req, res) => {
  const logs = await Log.find({ apiKey: req.apiKey }).sort({ timestamp: -1 }).limit(100);
  res.json(logs);
});

// Stats per website/user
app.get("/stats", async (req, res) => {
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
});

// --- Alerts ---
// Slack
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

// Email
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 465,
  secure: process.env.SMTP_SECURE === "true",
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

async function sendEmailAlert(subject, message) {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return;
  try {
    await transporter.sendMail({
      from: process.env.EMAIL_FROM,
      to: process.env.EMAIL_TO,
      subject,
      text: message,
    });
  } catch (err) {
    console.error("Email alert failed:", err);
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

      console.log(`[${new Date().toISOString()}] API_KEY: ${apiKey} | Total: ${total}, Failures: ${failures}, Rate: ${failureRate.toFixed(2)}%`);

      if (failureRate > (process.env.FAILURE_RATE_THRESHOLD || 20)) {
        const alertMsg = `🚨 High Silent Failures for API_KEY ${apiKey}: ${failureRate.toFixed(2)}% in last 5 minutes.`;
        console.log(alertMsg);
        await sendSlackAlert(alertMsg);
        await sendEmailAlert("SilentWatch Alert", alertMsg);
      }
    }
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Cron job error:`, err);
  }
});

// --- Start Server ---
app.listen(PORT, () => {
  console.log(`[SilentWatch Backend] Running on http://localhost:${PORT}`);
  console.log(`[SilentWatch Backend] Log retention: ${retentionDays} days`);
});
