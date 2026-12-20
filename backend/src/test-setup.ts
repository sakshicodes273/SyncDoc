if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'test-only-secret-that-is-never-used-outside-tests'
}

process.env.NODE_ENV = 'test'
delete process.env.MONGODB_URI
