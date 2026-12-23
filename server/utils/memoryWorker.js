import MemoryExtractionJob from "../models/MemoryExtractionJob.js";
import Thread from "../models/Thread.js";
import User from "../models/User.js";
import { extractMemoryCandidates } from "./nexoraai.js";
import {
    getExplicitMemoryInstruction,
    isCredentialMemory,
    isMemoryWorthyMessage,
    isSensitiveMemory,
    upsertMemory,
} from "./memory.js";

const MAX_ATTEMPTS = 3;
const STALE_LOCK_MS = 5 * 60 * 1000;
const RETRY_DELAY_MS = 30 * 1000;
const POLL_DELAY_MS = 15 * 1000;
let draining = false;
let scheduled = false;

export const extractDeterministicMemories = (message) => {
    const nameMatch = message.match(/\bmy\s+name\s+is\s+([^\n,.!?]{1,80})/i);
    if (!nameMatch) return [];
    return [{ content: `My name is ${nameMatch[1].trim()}.`, category: "personal" }];
};

const scheduleDrain = () => {
    if (scheduled || draining) return;
    scheduled = true;
    setImmediate(() => {
        scheduled = false;
        void drainJobs();
    });
};

const claimNextJob = async () => {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_LOCK_MS);
    return MemoryExtractionJob.findOneAndUpdate({
        attempts: { $lt: MAX_ATTEMPTS },
        $or: [
            { status: "pending", nextRunAt: { $lte: now } },
            { status: "processing", lockedAt: { $lte: staleBefore } },
        ],
    }, {
        $set: { status: "processing", lockedAt: now },
        $inc: { attempts: 1 },
    }, { returnDocument: "after", sort: { createdAt: 1 } }).lean();
};

const jobIsActive = async (job) => MemoryExtractionJob.exists({
    _id: job._id,
    status: "processing",
    lockedAt: job.lockedAt,
});

const finishJob = (job, status, fields = {}) => MemoryExtractionJob.updateOne(
    { _id: job._id, status: "processing", lockedAt: job.lockedAt },
    { $set: { status, lockedAt: null, ...fields } },
);

const processJob = async (job) => {
    try {
        const user = await User.findById(job.userId).select("memoryEnabled memoryVersion").lean();
        if (!user || user.memoryEnabled === false || (user.memoryVersion || 0) !== (job.memoryVersion || 0)) {
            await finishJob(job, "cancelled");
            return;
        }

        const thread = await Thread.findOne({ threadId: job.threadId, userId: job.userId }).select("message").lean();
        if (!thread) {
            await finishJob(job, "completed");
            return;
        }
        const sourceMessage = thread.message.find((message) => String(message._id) === job.sourceMessageId && message.role === "user");
        if (!sourceMessage || getExplicitMemoryInstruction(sourceMessage.content)) {
            await finishJob(job, "completed");
            return;
        }
        const userMessages = [sourceMessage.content];

        const deterministicMemories = extractDeterministicMemories(sourceMessage.content);
        if (deterministicMemories.length > 0) {
            if (await jobIsActive(job)) {
                await upsertMemory({
                    userId: job.userId,
                    ...deterministicMemories[0],
                    sourceThreadId: job.threadId,
                    expectedMemoryVersion: job.memoryVersion || 0,
                });
            }
            await finishJob(job, "completed");
            return;
        }

        const candidates = await extractMemoryCandidates(userMessages);
        if (!await jobIsActive(job)) return;

        const explicitFacts = userMessages
            .map((message) => getExplicitMemoryInstruction(message))
            .filter((instruction) => instruction?.action === "remember");
        for (const candidate of candidates) {
            if (!candidate || typeof candidate.content !== "string") continue;
            const content = candidate.content.trim();
            if (!content || content.length > 400 || isCredentialMemory(content)) continue;
            const terms = content.toLocaleLowerCase().split(/[^\p{L}\p{N}+#.-]+/u).filter(Boolean);
            const explicitlyRequested = explicitFacts.some((fact) =>
                terms.some((term) => fact.content.toLocaleLowerCase().includes(term))
                || fact.content.toLocaleLowerCase().includes(content.toLocaleLowerCase()),
            );
            if (isSensitiveMemory(content) && !explicitlyRequested) continue;
            await upsertMemory({
                userId: job.userId,
                content,
                category: candidate.category,
                explicitlyRequested,
                sourceThreadId: job.threadId,
                expectedMemoryVersion: job.memoryVersion || 0,
            });
        }
        await finishJob(job, "completed", { lastErrorCode: null });
    } catch (error) {
        const failedPermanently = job.attempts >= MAX_ATTEMPTS;
        await finishJob(job, failedPermanently ? "failed" : "pending", {
            nextRunAt: new Date(Date.now() + RETRY_DELAY_MS),
            lastErrorCode: String(error?.status || error?.code || error?.name || "extraction_error").slice(0, 40),
        }).catch(() => {});
        console.warn("Background memory job failed", JSON.stringify({
            jobId: String(job._id),
            attempts: job.attempts,
            status: error?.status ?? null,
            code: error?.code || error?.name || "extraction_error",
        }));
    }
};

async function drainJobs() {
    if (draining) return;
    draining = true;
    try {
        while (true) {
            const job = await claimNextJob();
            if (!job) break;
            await processJob(job);
        }
    } catch (error) {
        console.warn("Memory job queue unavailable", error.name);
    } finally {
        draining = false;
        const timer = setTimeout(scheduleDrain, POLL_DELAY_MS);
        timer.unref?.();
    }
}

export const enqueueMemoryExtraction = async ({ userId, threadId, sourceMessageId, memoryVersion = 0 }) => {
    if (!userId || !threadId || !sourceMessageId) return;
    await MemoryExtractionJob.updateOne(
        { userId, threadId, sourceMessageId },
        { $setOnInsert: { userId, threadId, sourceMessageId, memoryVersion, status: "pending", nextRunAt: new Date() } },
        { upsert: true },
    );
    scheduleDrain();
};

export const startMemoryWorker = () => scheduleDrain();

export const cancelPendingMemoryJobs = async (userId) => {
    await MemoryExtractionJob.updateMany(
        { userId, status: { $in: ["pending", "processing"] } },
        { $set: { status: "cancelled", lockedAt: null } },
    );
};

export const shouldQueueMemoryExtraction = isMemoryWorthyMessage;
