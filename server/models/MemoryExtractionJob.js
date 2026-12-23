import mongoose from "mongoose";

const MemoryExtractionJobSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    threadId: { type: String, required: true, maxlength: 80 },
    sourceMessageId: { type: String, required: true, maxlength: 80 },
    memoryVersion: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["pending", "processing", "completed", "failed", "cancelled"], default: "pending" },
    attempts: { type: Number, default: 0, min: 0, max: 5 },
    nextRunAt: { type: Date, default: Date.now },
    lockedAt: { type: Date, default: null },
    lastErrorCode: { type: String, maxlength: 40, default: null },
}, { timestamps: true });

MemoryExtractionJobSchema.index({ userId: 1, threadId: 1, sourceMessageId: 1 }, { unique: true });
MemoryExtractionJobSchema.index({ status: 1, nextRunAt: 1, createdAt: 1 });
MemoryExtractionJobSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.model("MemoryExtractionJob", MemoryExtractionJobSchema);
