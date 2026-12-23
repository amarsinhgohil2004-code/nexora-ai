
import express from "express";
import cors from "cors";
import "dotenv/config";
import mongoose from "mongoose";
import chatRoutes from "./routes/chat.js";
import cookieParser from "cookie-parser";
import authRoutes from "./routes/auth.js";
import memoryRoutes from "./routes/memory.js";
import { startMemoryWorker } from "./utils/memoryWorker.js";


const app = express();
const PORT = process.env.PORT || 8080;

app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));
app.use(cookieParser());

const normalizeOrigin = (value) => {
    try {
        const url = new URL(value.trim());
        if (url.protocol !== "http:" && url.protocol !== "https:") return null;
        return url.origin;
    } catch {
        return null;
    }
};

const configuredClientOrigins = (process.env.CLIENT_URL || "")
    .split(",")
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean);

const allowedOrigins = new Set([
    "http://localhost:5173",
    "https://nexora-ai-2026.vercel.app",
    "https://nexora-ai-zeta-khaki.vercel.app",
    ...configuredClientOrigins,
]);
const corsOriginErrorCode = "CORS_ORIGIN_NOT_ALLOWED";

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
            return callback(null, true);
        }

        console.warn("CORS blocked unapproved origin", origin);
        const error = new Error("Origin not allowed");
        error.code = corsOriginErrorCode;
        return callback(error);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
}));

app.use((error, _req, res, next) => {
    if (error.code === corsOriginErrorCode) {
        return res.status(403).json({ error: "This origin is not allowed to access Nexora AI." });
    }
    return next(error);
});

// Mount routes AFTER CORS
app.use("/api/auth", authRoutes);
app.use("/api/memory", memoryRoutes);
app.use("/api", chatRoutes);

app.get("/healthz", (_req, res) => {
    const databaseReady = mongoose.connection.readyState === 1;
    return res.status(databaseReady ? 200 : 503).json({
        status: databaseReady ? "ok" : "database-unavailable",
    });
});

const connectDb = async () => {
    if (!process.env.MONGO_URI) {
        throw new Error("MONGO_URI is not configured");
    }
    try {
        await mongoose.connect(process.env.MONGO_URI, {
            serverSelectionTimeoutMS: 10000,
            maxPoolSize: 10,
        });
        console.log("Database connected");
    } catch (err) {
        console.error("Database connection failed:", err.message);
        throw err;
    }
};

const startServer = async () => {
    try {
        await connectDb();
        startMemoryWorker();
    } catch {
        process.exitCode = 1;
        return;
    }
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
};

startServer();
