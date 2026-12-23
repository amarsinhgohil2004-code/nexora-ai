import { createHash } from "node:crypto";
import Memory from "../models/Memory.js";
import User from "../models/User.js";

const STOP_WORDS = new Set([
    "about", "after", "again", "also", "and", "are", "because", "been", "before", "being", "but", "can", "could", "did", "does", "doing", "for", "from", "had", "has", "have", "how", "into", "its", "just", "make", "me", "more", "most", "not", "our", "please", "she", "should", "some", "than", "that", "the", "their", "them", "then", "there", "these", "they", "this", "those", "through", "too", "was", "were", "what", "when", "where", "which", "while", "who", "why", "will", "with", "would", "you", "your", "i", "im", "ive", "my", "mine", "we", "us", "a", "an", "as", "at", "be", "by", "he", "her", "him", "in", "is", "it", "of", "on", "or", "to",
]);
const MEMORY_CATEGORIES = new Set(["personal", "preference", "interest", "skill", "project", "other"]);
const GENERIC_MEMORY_ACTIONS = new Set(["use", "prefer", "like", "love", "enjoy", "work", "study", "build", "speak", "program"]);
const SENSITIVE_PATTERN = /\b(password|passcode|pin code|secret key|api key|access token|refresh token|private key|social security|ssn|credit card|bank account|account number|medical condition|health condition|diagnosis|medication|therapy|political affiliation|political party|religion|sexual orientation|biometric|passport number|driver'?s license|date of birth|birth date|home address|street address|phone number|exact location|immigration status|criminal record)\b/i;
const CREDENTIAL_PATTERN = /\b(password|passcode|pin code|secret key|api key|access token|refresh token|private key|credit card|bank account|account number|social security|ssn)\b/i;
const EMAIL_PATTERN = /\b[\w.+-]{1,64}@[\w.-]+\.[a-z]{2,}\b/i;
const LONG_PHONE_PATTERN = /\+?\d[\d\s().-]{7,}\d/;

export const normalizeMemoryContent = (value) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?,;:]+$/g, "");

export const memoryKeywords = (value) => [...new Set(
    (value.toLocaleLowerCase().match(/[\p{L}\p{N}+#.-]+/gu) || [])
        .map((word) => ({ uses: "use", using: "use", used: "use", prefers: "prefer", preference: "prefer", likes: "like", loves: "love", enjoys: "enjoy", works: "work", projects: "project", languages: "language" })[word] || word)
        .filter((word) => word.length >= 2 && !STOP_WORDS.has(word))
        .slice(0, 32),
)];

export const isSensitiveMemory = (value) => SENSITIVE_PATTERN.test(value) || EMAIL_PATTERN.test(value) || LONG_PHONE_PATTERN.test(value);
export const isCredentialMemory = (value) => CREDENTIAL_PATTERN.test(value);

export const isMemoryWorthyMessage = (message) => /\b(remember(?:\s+that)?|my\s+(?:name|pronouns|project|goal|preference)|i(?:'m| am)\s+(?:a|an|working|building|developing|learning|studying)|i\s+(?:use|prefer|like|love|work|study|build|speak|program|enjoy)|i(?:'m| am)\s+interested\s+in)\b/i.test(message);

export const getExplicitMemoryInstruction = (message) => {
    const command = "(remember|forget)(?:\\s+that)?\\s+(.+?)\\s*[.!?]?\\s*$";
    const match = message.match(new RegExp(`^\\s*(?:please\\s+)?${command}`, "i"))
        || message.match(new RegExp(`^\\s*(?:(?:can|could|would)\\s+you|i\\s+want\\s+you\\s+to|i(?:'d|\\s+would)\\s+like\\s+you\\s+to)\\s+${command}`, "i"));
    if (!match) return null;
    const content = match[2].trim();
    if (!content || content.length > 400) return null;
    return { action: match[1].toLowerCase(), content };
};

const deriveCategory = (content) => {
    if (/\b(prefer|preference|like|love|enjoy|want)\b/i.test(content)) return "preference";
    if (/\b(project|building|developing|working on|app|application)\b/i.test(content)) return "project";
    if (/\b(program|programming|language|typescript|javascript|python|java|rust|skill|experience)\b/i.test(content)) return "skill";
    if (/\b(interested|interest|hobby|hobbies|enjoy|fan of)\b/i.test(content)) return "interest";
    if (/\b(name|pronouns|profession|job|student|i am|i'm)\b/i.test(content)) return "personal";
    return "other";
};

export const upsertMemory = async ({ userId, content, category, explicitlyRequested = false, sourceThreadId = null, expectedMemoryVersion }) => {
    const normalized = normalizeMemoryContent(content);
    if (!normalized || content.length > 400 || isCredentialMemory(content) || (isSensitiveMemory(content) && !explicitlyRequested)) return null;
    const contentHash = createHash("sha256").update(normalized).digest("hex");
    const safeCategory = MEMORY_CATEGORIES.has(category) ? category : deriveCategory(content);
    const keywords = memoryKeywords(content);

    if (expectedMemoryVersion !== undefined) {
        const account = await User.findById(userId).select("memoryEnabled memoryVersion").lean();
        if (!account || account.memoryEnabled === false || (account.memoryVersion || 0) !== expectedMemoryVersion) return null;
    }

    const savedMemory = await Memory.findOneAndUpdate(
        { userId, contentHash },
        {
            $set: { content: content.trim(), category: safeCategory, keywords, sourceThreadId, explicitlyRequested },
            $setOnInsert: { userId, contentHash },
        },
        { upsert: true, returnDocument: "after", runValidators: true },
    ).lean();
    if (!savedMemory) return null;
    if (expectedMemoryVersion !== undefined) {
        const account = await User.findById(userId).select("memoryEnabled memoryVersion").lean();
        if (!account || account.memoryEnabled === false || (account.memoryVersion || 0) !== expectedMemoryVersion) {
            await Memory.deleteOne({ _id: savedMemory._id, userId });
            return null;
        }
    }
    return savedMemory;
};

export const findRelevantMemories = async (userId, message) => {
    const queryKeywords = memoryKeywords(message);
    const broadRecall = /\b(what do you remember|what do you know about me|what have i told you|list my memories)\b/i.test(message);
    if (queryKeywords.length === 0 && !broadRecall) return [];

    const filter = broadRecall
        ? { userId }
        : { userId, keywords: { $in: queryKeywords.slice(0, 12) } };
    const candidates = await Memory.find(filter)
        .select("category content keywords updatedAt")
        .sort({ updatedAt: -1 })
        .limit(broadRecall ? 8 : 16)
        .lean();

    const ranked = candidates.map((memory) => ({
        ...memory,
        score: broadRecall ? 1 : memory.keywords.reduce((score, word) => score + (queryKeywords.includes(word) ? 1 : 0), 0),
    })).filter((memory) => memory.score > 0);

    return ranked.sort((a, b) => b.score - a.score || new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 6);
};

export const applyExplicitMemoryInstruction = async ({ userId, instruction, sourceThreadId, memoryVersion }) => {
    if (!instruction) return { action: null, memory: null };
    if (instruction.action === "remember") {
        const memory = await upsertMemory({
            userId,
            content: instruction.content,
            category: deriveCategory(instruction.content),
            explicitlyRequested: true,
            sourceThreadId,
            expectedMemoryVersion: memoryVersion,
        });
        return { action: "remember", memory };
    }

    const terms = memoryKeywords(instruction.content);
    if (terms.length === 0) return { action: "forget", deleted: 0 };
    const specificTerms = terms.filter((term) => !GENERIC_MEMORY_ACTIONS.has(term));
    const matchTerms = specificTerms.length ? specificTerms : terms;
    const candidates = await Memory.find({ userId, keywords: { $in: matchTerms.slice(0, 12) } })
        .select("_id keywords")
        .limit(100)
        .lean();
    const ids = candidates
        .filter((memory) => memory.keywords.some((keyword) => matchTerms.includes(keyword)))
        .map((memory) => memory._id);
    if (ids.length === 0) return { action: "forget", deleted: 0 };
    const result = await Memory.deleteMany({ userId, _id: { $in: ids } });
    return { action: "forget", deleted: result.deletedCount || 0 };
};
