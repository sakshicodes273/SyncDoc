import { createServer } from 'node:http'
import { app } from './app.js'
import { attachCollaborationServer } from './collaboration/socket-server.js'
import { connectToDatabase } from './config/database.js'
import { env } from './config/env.js'

async function startServer(): Promise<void> {
  await connectToDatabase()
  const httpServer = createServer(app)
  attachCollaborationServer(httpServer)
  httpServer.listen(env.API_PORT, () => {
    console.info(`SyncDoc API listening on http://localhost:${env.API_PORT}`)
  })
}

startServer().catch((error: unknown) => {
  console.error('Unable to start SyncDoc API.', error)
  process.exitCode = 1
})
