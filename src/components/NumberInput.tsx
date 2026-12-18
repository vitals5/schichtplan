import { useEffect, useRef, useState } from 'react'
import {
  clampNumericValue,
  parseNumericDraft,
  sanitizeNumericDraft,
} from '../utils/numberInput'

interface BaseNumberInputProps {
  min?: number
  max?: number
  fallback?: number
  integer?: boolean
  allowNegative?: boolean
  placeholder?: string
  className?: string
  id?: string
  'aria-label'?: string
  disabled?: boolean
}

type StrictNumberInputProps = BaseNumberInputProps & {
  allowEmpty?: false
  value: number
  onChange: (value: number) => void
}

type OptionalNumberInputProps = BaseNumberInputProps & {
  allowEmpty: true
  value: number | undefined
  onChange: (value: number | undefined) => void
}

export type NumberInputProps = StrictNumberInputProps | OptionalNumberInputProps

function formatNumericValue(value: number | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

export function NumberInput(props: NumberInputProps) {
  const {
    min,
    max,
    fallback,
    integer = false,
    allowNegative = false,
    placeholder,
    className,
    id,
    disabled,
  } = props

  const [text, setText] = useState<string>(() => formatNumericValue(props.value))
  const focusedRef = useRef(false)

  useEffect(() => {
    if (!focusedRef.current) {
      setText(formatNumericValue(props.value))
    }
  }, [props.value])

  const handleFocus = () => {
    focusedRef.current = true
  }

  const handleChange = (raw: string) => {
    const clean = sanitizeNumericDraft(raw, {
      allowDecimal: !integer,
      allowNegative,
    })
    setText(clean)

    if (clean === '') {
      if (props.allowEmpty) {
        props.onChange(undefined)
      }
      return
    }

    const parsed = parseNumericDraft(clean, {
      min,
      max,
      integer,
      allowNegative,
    })
    if (parsed !== null) {
      props.onChange(parsed)
    }
  }

  const handleBlur = () => {
    focusedRef.current = false
    const trimmed = text.trim()

    if (trimmed === '') {
      if (props.allowEmpty) {
        setText('')
        props.onChange(undefined)
        return
      }
      const fb = clampNumericValue(fallback ?? props.value ?? min ?? 0, {
        min,
        max,
        integer,
      })
      setText(String(fb))
      props.onChange(fb)
      return
    }

    const parsed = parseNumericDraft(trimmed, {
      min,
      max,
      integer,
      allowNegative,
    })
    if (parsed !== null) {
      setText(String(parsed))
      props.onChange(parsed)
      return
    }

    if (props.allowEmpty && (props.value === undefined || !Number.isFinite(props.value))) {
      setText('')
      props.onChange(undefined)
      return
    }

    const reverted = clampNumericValue(props.value ?? fallback ?? min ?? 0, {
      min,
      max,
      integer,
    })
    setText(String(reverted))
    props.onChange(reverted)
  }

  return (
    <input
      id={id}
      type="text"
      inputMode={allowNegative ? 'text' : integer ? 'numeric' : 'decimal'}
      autoComplete="off"
      spellCheck={false}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={props['aria-label']}
      value={text}
      onFocus={handleFocus}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
      className={className}
    />
  )
}
