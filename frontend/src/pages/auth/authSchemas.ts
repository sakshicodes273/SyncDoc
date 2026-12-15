import { z } from 'zod'

const emailField = z.string().trim().email('Enter a valid email address.')
const passwordField = z.string()
  .min(8, 'Use at least 8 characters.')
  .max(128, 'Use 128 characters or fewer.')
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Password must not exceed 72 UTF-8 bytes.')

export const loginSchema = z.object({
  email: emailField,
  password: z.string()
    .min(1, 'Enter your password.')
    .max(128, 'Use 128 characters or fewer.')
    .refine((value) => new TextEncoder().encode(value).length <= 72, 'Password must not exceed 72 UTF-8 bytes.'),
})

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(80, 'Name must be 80 characters or fewer.'),
  email: emailField,
  password: passwordField,
  confirmPassword: z.string().min(1, 'Confirm your password.'),
}).refine((values) => values.password === values.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
})

export const forgotPasswordSchema = z.object({
  email: emailField,
})

export type AuthFieldName = 'name' | 'email' | 'password' | 'confirmPassword'
export type AuthFormValues = {
  name: string
  email: string
  password: string
  confirmPassword: string
}
