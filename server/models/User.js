
import mongoose from "mongoose";

const UserSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 50
        },
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: 254
        },
        password: {
            type: String,
            required: true,
            select: false
        },
        memoryEnabled: {
            type: Boolean,
            default: true,
        },
        memoryVersion: {
            type: Number,
            default: 0,
            min: 0,
        },
    },
    { timestamps: true }
);

export default mongoose.model("User", UserSchema);
