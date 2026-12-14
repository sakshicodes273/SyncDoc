import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import type { InputHTMLAttributes } from 'react'

type AuthFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  error?: string
  passwordToggle?: boolean
  labelHidden?: boolean
}

export function AuthField({ label, error, passwordToggle, labelHidden, id, type, ...inputProps }: AuthFieldProps) {
  const [visible, setVisible] = useState(false)
  const inputId = id ?? inputProps.name
  const inputType = passwordToggle ? (visible ? 'text' : 'password') : type

  return (
    <div className="form-field">
      <label className={`field-label${labelHidden ? ' sr-only' : ''}`} htmlFor={inputId}>{label}</label>
      <div className={`field-control${error ? ' field-control-error' : ''}`}>
        <input id={inputId} type={inputType} aria-invalid={Boolean(error)} aria-describedby={error ? `${inputId}-error` : undefined} {...inputProps} />
        {passwordToggle && (
          <button
            className="password-toggle"
            type="button"
            aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible((current) => !current)}
          >
            {visible ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        )}
      </div>
      {error && <span className="field-error" id={`${inputId}-error`}>{error}</span>}
    </div>
  )
}
