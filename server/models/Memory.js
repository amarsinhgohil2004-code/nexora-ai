import mongoose from "mongoose";

const MemorySchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    category: {
        type: String,
        enum: ["personal", "preference", "interest", "skill", "project", "other"],
        default: "other",
        required: true,
    },
    content: {
        type: String,
        trim: true,
        required: true,
        maxlength: 400,
    },
    contentHash: {
        type: String,
        required: true,
        maxlength: 64,
    },
    keywords: [{ type: String, maxlength: 40 }],
    sourceThreadId: { type: String, maxlength: 80, default: null },
    explicitlyRequested: { type: Boolean, default: false },
}, { timestamps: true });

MemorySchema.index({ userId: 1, contentHash: 1 }, { unique: true });
MemorySchema.index({ userId: 1, keywords: 1, updatedAt: -1 });

export default mongoose.model("Memory", MemorySchema);
