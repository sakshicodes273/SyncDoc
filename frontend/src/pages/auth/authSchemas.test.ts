import { describe, expect, it } from 'vitest'
import { forgotPasswordSchema, loginSchema, registerSchema } from './authSchemas'

describe('authentication form validation', () => {
  it('rejects malformed email and empty login password', () => {
    expect(loginSchema.safeParse({ email: 'not-an-email', password: '' }).success).toBe(false)
  })

  it('requires matching passwords and a sufficiently long password at registration', () => {
    const result = registerSchema.safeParse({
      name: 'Jordan Davis',
      email: 'jordan@example.com',
      password: 'a-secure-password',
      confirmPassword: 'a-different-password',
    })

    it('rejects passwords that exceed bcrypt’s UTF-8 byte limit', () => {
      const values = {
        name: 'Jordan Davis',
        email: 'jordan@example.com',
        password: 'é'.repeat(37),
        confirmPassword: 'é'.repeat(37),
      }

      expect(registerSchema.safeParse(values).success).toBe(false)
      expect(loginSchema.safeParse({ email: values.email, password: values.password }).success).toBe(false)
    })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes('confirmPassword'))).toBe(true)
    }
  })

  it('accepts a valid password-reset email without implying a reset was sent', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'jordan@example.com' }).success).toBe(true)
  })
})
