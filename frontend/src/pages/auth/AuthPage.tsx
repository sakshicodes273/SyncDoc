import { ArrowLeft, ArrowRight, Check, FileText, LockKeyhole, ShieldCheck } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { AuthField } from '../../components/common/AuthField'
import { Button } from '../../components/ui/button'
import { ApiError, authApi, authQueryKey } from '../../lib/api'
import { forgotPasswordSchema, loginSchema, registerSchema, type AuthFieldName, type AuthFormValues } from './authSchemas'

type AuthMode = 'login' | 'register' | 'forgot'

const modes = {
  login: {
    eyebrow: 'WELCOME BACK',
    title: 'Sign in to your workspace',
    description: 'Pick up where your team left off.',
    submit: 'Sign in',
  },
  register: {
    eyebrow: 'GET STARTED',
    title: 'Create your account',
    description: 'A calmer, clearer way to work on documents together.',
    submit: 'Create account',
  },
  forgot: {
    eyebrow: 'ACCOUNT RECOVERY',
    title: 'Reset your password',
    description: 'Enter the email address associated with your account.',
    submit: 'Send reset link',
  },
}

const fieldNames: Record<string, AuthFieldName> = {
  name: 'name',
  email: 'email',
  password: 'password',
  confirmPassword: 'confirmPassword',
}

export function AuthPage({ mode }: { mode: AuthMode }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const copy = modes[mode]
  const schema = mode === 'login' ? loginSchema : mode === 'register' ? registerSchema : forgotPasswordSchema
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<AuthFormValues>({
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    clearErrors()
    const formValues = mode === 'register'
      ? values
      : mode === 'login'
        ? { email: values.email, password: values.password }
        : { email: values.email }
    const result = schema.safeParse(formValues)

    if (!result.success) {
      for (const issue of result.error.issues) {
        const fieldName = issue.path[0]
        if (typeof fieldName === 'string' && fieldNames[fieldName]) {
          setError(fieldNames[fieldName], { type: 'validate', message: issue.message })
        }
      }
      return
    }

    if (mode === 'forgot') {
      setError('root.server', {
        type: 'unavailable',
        message: 'Password recovery is not available yet. No reset request was sent.',
      })
      return
    }

    try {
      const session = mode === 'register'
        ? await authApi.register({
          fullName: values.name,
          email: values.email,
          password: values.password,
        })
        : await authApi.login({ email: values.email, password: values.password })
      queryClient.setQueryData(authQueryKey, session)
      navigate('/dashboard', { replace: true })
    } catch (error) {
      setError('root.server', {
        type: 'server',
        message: error instanceof ApiError ? error.message : 'Unable to reach SyncDoc. Please try again.',
      })
    }
  })

  return (
    <div className="auth-page">
      <aside className="auth-story">
        <div className="auth-story-inner">
          <Link className="brand auth-brand" to="/dashboard">
            <span className="brand-mark"><FileText size={19} strokeWidth={2.2} /></span>
            <span>sync<span className="brand-accent">doc</span></span>
          </Link>
          <div className="story-content">
            <div className="story-kicker"><span className="story-kicker-line" /> A BETTER WAY TO WORK TOGETHER</div>
            <h1>Good ideas deserve <span>good structure.</span></h1>
            <p>Bring your team’s documents, decisions, and next steps into one considered workspace.</p>
            <div className="story-preview">
              <div className="preview-topline">
                <span className="preview-document-icon"><FileText size={17} /></span>
                <span className="preview-status"><span /> Draft</span>
              </div>
              <strong>Product direction — Q3</strong>
              <div className="preview-lines"><i /><i /><i /></div>
              <div className="preview-footer">
                <div className="avatar-stack"><span>JD</span><span>ML</span><span>AR</span></div>
                <span>Shared with your team</span>
              </div>
            </div>
          </div>
          <div className="story-footer"><ShieldCheck size={15} /> A thoughtful foundation for your work</div>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-mobile-brand">
          <Link className="brand" to="/dashboard">
            <span className="brand-mark"><FileText size={19} strokeWidth={2.2} /></span>
            <span>sync<span className="brand-accent">doc</span></span>
          </Link>
        </div>
        <section className="auth-card" aria-labelledby="auth-title">
          <div className="auth-heading">
            <span className="auth-eyebrow">{copy.eyebrow}</span>
            <h2 id="auth-title">{copy.title}</h2>
            <p>{copy.description}</p>
          </div>

          {errors.root?.server?.message && (
            <div className="form-alert" role="alert">
              <LockKeyhole size={17} />
              <span>{errors.root.server.message}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={onSubmit} noValidate>
            {mode === 'register' && (
              <AuthField label="Full name" autoComplete="name" placeholder="Jordan Davis" {...register('name')} error={errors.name?.message} />
            )}
            <AuthField label="Work email" type="email" autoComplete="email" placeholder="you@company.com" {...register('email')} error={errors.email?.message} />
            {mode !== 'forgot' && (
              <>
                <div className="password-label-row">
                  <span className="field-label">Password</span>
                  {mode === 'login' && <Link className="text-link" to="/forgot-password">Forgot password?</Link>}
                </div>
                <AuthField
                  label="Password"
                  labelHidden
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  placeholder="Enter your password"
                  passwordToggle
                  {...register('password')}
                  error={errors.password?.message}
                />
                {mode === 'register' && (
                  <>
                    <p className="password-hint"><span className="hint-check"><Check size={12} /></span> Use at least 8 characters</p>
                    <AuthField label="Confirm password" autoComplete="new-password" placeholder="Re-enter your password" passwordToggle {...register('confirmPassword')} error={errors.confirmPassword?.message} />
                  </>
                )}
              </>
            )}
            <Button className="auth-submit" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Please wait…' : copy.submit}
              {!isSubmitting && <ArrowRight size={17} />}
            </Button>
          </form>

          <div className="auth-switch">
            {mode === 'login' ? (
              <>New to SyncDoc? <Link to="/register">Create an account</Link></>
            ) : mode === 'register' ? (
              <>Already have an account? <Link to="/login">Sign in</Link></>
            ) : (
              <Link to="/login" className="back-link"><ArrowLeft size={15} /> Back to sign in</Link>
            )}
          </div>
          <p className="auth-legal">Your session is protected with a secure, HttpOnly cookie.</p>
        </section>
        <div className="auth-disclaimer">Password recovery is not available yet</div>
      </main>
    </div>
  )
}
