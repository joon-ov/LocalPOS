import { z } from 'zod'

/**
 * Zod schemas for IPC inputs (architecture §4.2).
 * The same schemas validate in the renderer (early feedback) and in main
 * (authoritative). Field paths are stable so forms can map errors.
 */

export const USERNAME_MIN_LENGTH = 3
export const USERNAME_MAX_LENGTH = 32
export const PASSWORD_MAX_LENGTH = 128
export const STORE_NAME_MAX_LENGTH = 80

const passwordField = z
  .string()
  .min(1, 'Enter a password.')
  .max(PASSWORD_MAX_LENGTH, 'Use at most 128 characters.')

export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN_LENGTH, 'Use at least 3 characters.')
  .max(USERNAME_MAX_LENGTH, 'Use at most 32 characters.')
  .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores or hyphens.')

export const loginInputSchema = z.object({
  username: z.string().min(1, 'Enter your username.').max(64, 'That username is too long.'),
  password: z.string().min(1, 'Enter your password.').max(PASSWORD_MAX_LENGTH)
})

export const storeProfileInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Store name is required.')
    .max(STORE_NAME_MAX_LENGTH, 'Use at most 80 characters.'),
  address: z.string().trim().max(200, 'Use at most 200 characters.').default(''),
  contact: z.string().trim().max(80, 'Use at most 80 characters.').default(''),
  tin: z.string().trim().max(40, 'Use at most 40 characters.').default('')
})

export const setupInputSchema = z.object({
  store: storeProfileInputSchema,
  admin: z
    .object({
      fullName: z
        .string()
        .trim()
        .min(2, 'Use at least 2 characters.')
        .max(80, 'Use at most 80 characters.'),
      username: usernameSchema,
      password: passwordField,
      confirmPassword: passwordField
    })
    .refine((value) => value.password === value.confirmPassword, {
      message: 'Passwords do not match.',
      path: ['confirmPassword']
    })
})

export const changePasswordInputSchema = z
  .object({
    currentPassword: z.string().max(PASSWORD_MAX_LENGTH).optional(),
    newPassword: passwordField,
    confirmPassword: passwordField
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  })

export type LoginInput = z.infer<typeof loginInputSchema>
export type StoreProfileInput = z.infer<typeof storeProfileInputSchema>
export type SetupInput = z.infer<typeof setupInputSchema>
export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>
