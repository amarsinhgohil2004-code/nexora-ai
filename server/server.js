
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

const allowedOrigins = [
    "http://localhost:5173",
    "https://nexora-ai-zeta-khaki.vercel.app",
    process.env.CLIENT_URL,
].filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        if (
            !origin ||
            allowedOrigins.includes(origin) ||
            /^https:\/\/nexora-[a-z0-9-]+-nexoraai3\.vercel\.app$/.test(origin)
        ) {
            return callback(null, true);
        }

        console.log("CORS blocked origin:", origin);
        return callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
}));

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
