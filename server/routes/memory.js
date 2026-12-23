import express from "express";
import mongoose from "mongoose";
import Memory from "../models/Memory.js";
import MemoryExtractionJob from "../models/MemoryExtractionJob.js";
import User from "../models/User.js";
import requireAuth from "../middleware/requireAuth.js";
import { isCredentialMemory, upsertMemory } from "../utils/memory.js";

const router = express.Router();
const categories = new Set(["personal", "preference", "interest", "skill", "project", "other"]);
const normalizeContent = (value) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

router.use(requireAuth);

router.get("/", async (req, res) => {
    try {
        const [user, memories] = await Promise.all([
            User.findById(req.userId).select("memoryEnabled").lean(),
            Memory.find({ userId: req.userId }).select("category content explicitlyRequested createdAt updatedAt").sort({ updatedAt: -1 }).limit(100).lean(),
        ]);
        if (!user) return res.status(404).json({ error: "Account not found" });
        return res.json({ enabled: user.memoryEnabled !== false, memories });
    } catch (error) {
        console.error("Fetch memory settings failed", error.name);
        return res.status(500).json({ error: "Could not load memory settings." });
    }
});

router.patch("/settings", async (req, res) => {
    if (typeof req.body?.enabled !== "boolean") {
        return res.status(400).json({ error: "Memory enabled must be true or false." });
    }

    try {
        const user = await User.findByIdAndUpdate(
            req.userId,
            {
                $set: { memoryEnabled: req.body.enabled },
                ...(req.body.enabled ? {} : { $inc: { memoryVersion: 1 } }),
            },
            { returnDocument: "after", projection: { memoryEnabled: 1 } },
        ).lean();
        if (!user) return res.status(404).json({ error: "Account not found" });

        if (!req.body.enabled) {
            await MemoryExtractionJob.updateMany(
                { userId: req.userId, status: { $in: ["pending", "processing"] } },
                { $set: { status: "cancelled", lockedAt: null } },
            );
        }
        return res.json({ enabled: user.memoryEnabled !== false });
    } catch (error) {
        console.error("Update memory settings failed", error.name);
        return res.status(500).json({ error: "Could not update memory settings." });
    }
});

router.post("/", async (req, res) => {
    const content = normalizeContent(req.body?.content);
    const category = typeof req.body?.category === "string" ? req.body.category : "other";
    if (!content || content.length > 400 || !categories.has(category)) {
        return res.status(400).json({ error: "Enter a memory under 400 characters and choose a valid category." });
    }
    if (isCredentialMemory(content)) {
        return res.status(400).json({ error: "Nexora does not save passwords, keys, or financial credentials." });
    }

    try {
        const user = await User.findById(req.userId).select("memoryEnabled").lean();
        if (!user) return res.status(404).json({ error: "Account not found" });
        if (user.memoryEnabled === false) return res.status(409).json({ error: "Turn on memory before adding a memory." });
        const memory = await upsertMemory({ userId: req.userId, content, category, explicitlyRequested: true });
        if (!memory) return res.status(400).json({ error: "This memory cannot be saved." });
        return res.status(201).json({ memory });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ error: "That memory already exists." });
        console.error("Create memory failed", error.name);
        return res.status(500).json({ error: "Could not save that memory." });
    }
});

router.patch("/:memoryId", async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.memoryId)) return res.status(400).json({ error: "Invalid memory ID." });
    const content = normalizeContent(req.body?.content);
    const category = typeof req.body?.category === "string" ? req.body.category : "";
    if (!content || content.length > 400 || !categories.has(category)) {
        return res.status(400).json({ error: "Enter a memory under 400 characters and choose a valid category." });
    }
    if (isCredentialMemory(content)) {
        return res.status(400).json({ error: "Nexora does not save passwords, keys, or financial credentials." });
    }
    try {
        const existing = await Memory.findOne({ _id: req.params.memoryId, userId: req.userId }).select("explicitlyRequested");
        if (!existing) return res.status(404).json({ error: "Memory not found." });
        const updated = await upsertMemory({
            userId: req.userId,
            content,
            category,
            explicitlyRequested: existing.explicitlyRequested,
        });
        if (String(updated._id) !== String(existing._id)) {
            await Memory.deleteOne({ _id: existing._id, userId: req.userId });
        }
        return res.json({ memory: updated });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ error: "That memory already exists." });
        console.error("Update memory failed", error.name);
        return res.status(500).json({ error: "Could not update that memory." });
    }
});

router.delete("/", async (req, res) => {
    try {
        await User.updateOne({ _id: req.userId }, { $inc: { memoryVersion: 1 } });
        const [result] = await Promise.all([
            Memory.deleteMany({ userId: req.userId }),
            MemoryExtractionJob.updateMany(
                { userId: req.userId, status: { $in: ["pending", "processing"] } },
                { $set: { status: "cancelled", lockedAt: null } },
            ),
        ]);
        return res.json({ deleted: result.deletedCount || 0 });
    } catch (error) {
        console.error("Clear memories failed", error.name);
        return res.status(500).json({ error: "Could not clear saved memories." });
    }
});

router.delete("/:memoryId", async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.memoryId)) return res.status(400).json({ error: "Invalid memory ID." });
    try {
        const deleted = await Memory.findOneAndDelete({ _id: req.params.memoryId, userId: req.userId });
        if (!deleted) return res.status(404).json({ error: "Memory not found." });
        return res.json({ success: true });
    } catch (error) {
        console.error("Delete memory failed", error.name);
        return res.status(500).json({ error: "Could not delete that memory." });
    }
});

export default router;
