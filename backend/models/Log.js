import mongoose from "mongoose";

const logSchema = new mongoose.Schema({
  userId: { type: String, required: true },      // unique per website/user
  siteUrl: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
  events: [
    {
      type: { type: String },
      failureType: { type: String },
      description: String,
      target: String,
    }
  ]
});

// Auto-delete old logs
const retentionDays = parseInt(process.env.LOG_RETENTION_DAYS || "30", 10);
logSchema.index({ timestamp: 1 }, { expireAfterSeconds: retentionDays * 86400 });

export default mongoose.model("Log", logSchema);
