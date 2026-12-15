import { Schema, model } from 'mongoose'

export interface UserRecord {
  fullName: string
  email: string
  passwordHash: string
  authVersion: number
}

const userSchema = new Schema<UserRecord>({
  fullName: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  authVersion: { type: Number, required: true, default: 0, select: false },
}, { timestamps: true })

userSchema.index({ email: 1 }, { unique: true })

export const User = model<UserRecord>('User', userSchema)
