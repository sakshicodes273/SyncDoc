import mongoose from 'mongoose'
import { env } from './env.js'

export async function connectToDatabase(): Promise<void> {
  if (!env.MONGODB_URI) {
    console.warn('MONGODB_URI is not set; starting API without database connectivity.')
    return
  }

  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  })
  console.info('Connected to MongoDB.')
}
