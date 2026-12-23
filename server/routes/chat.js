import express from "express";
import { randomUUID } from "node:crypto";
import Thread from "../models/Thread.js";
import User from "../models/User.js";
import { nexoraAIAPIResponse, getAIErrorDetails, getPublicAIError } from "../utils/nexoraai.js";
import { applyExplicitMemoryInstruction, findRelevantMemories, getExplicitMemoryInstruction } from "../utils/memory.js";
import { enqueueMemoryExtraction, shouldQueueMemoryExtraction } from "../utils/memoryWorker.js";
import requireAuth from "../middleware/requireAuth.js";

const router = express.Router();
const MAX_MESSAGE_LENGTH = 12000;
const MAX_THREAD_ID_LENGTH = 80;
const MAX_CONTEXT_MESSAGES = 24;
const MAX_CONTEXT_CHARACTERS = 30000;
const providerMetadata = () => {
    const provider = (process.env.AI_PROVIDER || "gemini").toLowerCase();
    return {
        provider,
        model: process.env.AI_MODEL || (provider === "openai-compatible" ? "openai/gpt-oss-120b" : "gemini-3.8-flash"),
    };
};

router.use(requireAuth);

router.get("/thread", async (req, res) => {
    try {
        const threads = await Thread.find({ userId: req.userId })
            .select("threadId title updatedAt")
            .sort({ updatedAt: -1 })
            .lean();
        return res.json(threads);
    } catch (error) {
        console.error("Fetch threads error:", error.message);
        return res.status(500).json({ error: "Failed to fetch threads" });
    }
});

router.delete("/thread", async (req, res) => {
    try {
        const result = await Thread.deleteMany({ userId: req.userId });
        return res.json({ deleted: result.deletedCount || 0 });
    } catch (error) {
        console.error("Clear conversation history failed", error.name);
        return res.status(500).json({ error: "Could not clear conversation history." });
    }
});

router.get("/thread/:threadId", async (req, res) => {
    try {
        const thread = await Thread.findOne({ threadId: req.params.threadId, userId: req.userId }).lean();
        if (!thread) return res.status(404).json({ error: "Thread not found" });
        return res.json(thread);
    } catch (error) {
        console.error("Fetch thread error:", error.message);
        return res.status(500).json({ error: "Failed to fetch thread" });
    }
});

router.patch("/thread/:threadId", async (req, res) => {
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title || title.length > 100) {
        return res.status(400).json({ error: "Title must be between 1 and 100 characters" });
    }

    try {
        const thread = await Thread.findOneAndUpdate(
            { threadId: req.params.threadId, userId: req.userId },
            { $set: { title, updatedAt: new Date() } },
            { returnDocument: "after", projection: { threadId: 1, title: 1 } },
        ).lean();
        if (!thread) return res.status(404).json({ error: "Thread not found" });
        return res.json(thread);
    } catch (error) {
        console.error("Rename thread error:", error.message);
        return res.status(500).json({ error: "Failed to rename thread" });
    }
});

router.delete("/thread/:threadId", async (req, res) => {
    try {
        const deletedThread = await Thread.findOneAndDelete({ threadId: req.params.threadId, userId: req.userId });
        if (!deletedThread) return res.status(404).json({ error: "Thread not found" });
        return res.json({ success: "Thread successfully deleted" });
    } catch (error) {
        console.error("Delete thread error:", error.message);
        return res.status(500).json({ error: "Failed to delete thread" });
    }
});

const boundedMessages = (messages) => {
    let recent = messages.slice(-MAX_CONTEXT_MESSAGES).map(({ role, content }) => ({ role, content }));
    if (recent[0]?.role === "assistant") recent = recent.slice(1);

    let remaining = MAX_CONTEXT_CHARACTERS;
    const kept = [];
    for (let index = recent.length - 1; index >= 0 && remaining > 0; index -= 1) {
        const message = recent[index];
        const content = message.content.slice(-remaining);
        kept.push({ role: message.role, content });
        remaining -= content.length;
    }
    return kept.reverse();
};

const sendEvent = (res, payload) => {
    if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
};

router.post("/chat", async (req, res) => {
    const { threadId, message, regenerate = false } = req.body || {};
    const normalizedMessage = typeof message === "string" ? message.trim() : "";

    if (typeof threadId !== "string" || !threadId.trim() || threadId.length > MAX_THREAD_ID_LENGTH) {
        return res.status(400).json({ error: "A valid thread ID is required" });
    }
    if (!normalizedMessage || normalizedMessage.length > MAX_MESSAGE_LENGTH) {
        return res.status(400).json({ error: `Message must be between 1 and ${MAX_MESSAGE_LENGTH} characters` });
    }
    if (typeof regenerate !== "boolean") {
        return res.status(400).json({ error: "Invalid regenerate value" });
    }

    const requestStartedAt = Date.now();
    const requestId = randomUUID();
    const configuredProvider = providerMetadata();
    console.info("AI request started", JSON.stringify({ requestId, ...configuredProvider }));
    try {
        const [existingThread, account] = await Promise.all([
            Thread.findOne({ threadId, userId: req.userId }),
            User.findById(req.userId).select("memoryEnabled memoryVersion").lean(),
        ]);
        let thread = existingThread;
        const memoryEnabled = Boolean(account) && account.memoryEnabled !== false;

        if (!thread && regenerate) {
            return res.status(404).json({ error: "Thread not found" });
        }
        if (!thread) {
            const existingThread = await Thread.exists({ threadId });
            if (existingThread) return res.status(404).json({ error: "Thread not found" });
            thread = new Thread({ threadId, userId: req.userId, title: normalizedMessage.slice(0, 100), message: [] });
        }

        if (regenerate) {
            const latestUserMessage = [...thread.message].reverse().find((item) => item.role === "user");
            if (!latestUserMessage || latestUserMessage.content !== normalizedMessage) {
                return res.status(400).json({ error: "That response can no longer be regenerated" });
            }
            if (thread.message.at(-1)?.role === "assistant") thread.message.pop();
        } else {
            // A previous interrupted generation can leave a user message without a reply.
            if (thread.message.at(-1)?.role === "user") thread.message.pop();
            thread.message.push({ role: "user", content: normalizedMessage });
            if (thread.message.length === 1) thread.title = normalizedMessage.slice(0, 100);
        }

        thread.updatedAt = new Date();
        const explicitMemoryInstruction = getExplicitMemoryInstruction(normalizedMessage);
        let memoryContextPromise = Promise.resolve([]);
        if (memoryEnabled) {
            memoryContextPromise = (async () => {
                try {
                    if (explicitMemoryInstruction) {
                        const result = await applyExplicitMemoryInstruction({
                            userId: req.userId,
                            instruction: explicitMemoryInstruction,
                            sourceThreadId: threadId,
                            memoryVersion: account.memoryVersion || 0,
                        });
                        if (result.action === "forget") return [];
                        return result.memory ? [{ category: result.memory.category, content: result.memory.content }] : [];
                    }
                    return await findRelevantMemories(req.userId, normalizedMessage);
                } catch (error) {
                    console.warn("Memory context unavailable", error.name);
                    return [];
                }
            })();
        }
        await thread.save();
        const sourceMessageId = String(thread.message.at(-1)?._id || "");
        if (memoryEnabled && sourceMessageId && shouldQueueMemoryExtraction(normalizedMessage)) {
            setImmediate(() => {
                enqueueMemoryExtraction({ userId: req.userId, threadId, sourceMessageId, memoryVersion: account.memoryVersion || 0 })
                    .catch((error) => console.warn("Could not queue memory extraction", error.name));
            });
        }
        const memoryContext = await memoryContextPromise;
        const generationStartedAt = Date.now();

        const requestController = new AbortController();
        res.on("close", () => {
            if (!res.writableEnded) requestController.abort(new Error("Client disconnected"));
        });

        res.status(200);
        res.set({
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
        });
        res.flushHeaders();

        let firstTokenAt = null;
        let reply = "";
        let receivedChunks = 0;
        let activeModel = configuredProvider.model;

        try {
            const context = boundedMessages(thread.message);
            for await (const text of nexoraAIAPIResponse(context, requestController.signal, {
                requestId,
                onModel: (modelName) => { activeModel = modelName; },
                memories: memoryContext,
                memoryEnabled,
            })) {
                if (!text) continue;
                receivedChunks += 1;
                if (firstTokenAt === null) firstTokenAt = Date.now();
                reply += text;
                sendEvent(res, { type: "delta", text });
            }

            if (!reply) throw new Error("The AI provider returned an empty response.");
            thread.message.push({ role: "assistant", content: reply });
            thread.updatedAt = new Date();
            await thread.save();

            console.info("AI stream complete", JSON.stringify({
                requestId,
                provider: configuredProvider.provider,
                model: activeModel,
                configuredModel: configuredProvider.model,
                databaseAndRouteMs: generationStartedAt - requestStartedAt,
                firstTokenMs: firstTokenAt ? firstTokenAt - generationStartedAt : null,
                generationMs: Date.now() - generationStartedAt,
                totalMs: Date.now() - requestStartedAt,
                receivedChunks,
                outputCharacters: reply.length,
            }));
            sendEvent(res, { type: "done" });
            res.end();
            return;
        } catch (error) {
            if (requestController.signal.aborted || res.destroyed) return;
            const providerError = getAIErrorDetails(error, boundedMessages(thread.message));
            console.error("AI stream failed", JSON.stringify({
                requestId,
                provider: configuredProvider.provider,
                model: activeModel,
                configuredModel: configuredProvider.model,
                status: providerError.status,
                firstTokenMs: firstTokenAt ? firstTokenAt - generationStartedAt : null,
                generationMs: Date.now() - generationStartedAt,
                totalMs: Date.now() - requestStartedAt,
                receivedChunks,
                error: providerError.message,
            }));
            sendEvent(res, { type: "error", ...getPublicAIError(error) });
            return res.end();
        }
    } catch (error) {
        console.error("Chat request error:", error.message);
        return res.status(500).json({ error: "Something went wrong" });
    }
});

export default router;
