import type { InputHTMLAttributes, Ref } from 'react';

export type TextInputProps = InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> };

/** Text input with the shared design-system control contract. */
export function TextInput({ className, ...props }: TextInputProps) {
  return <input {...props} className={['ds-input', className].filter(Boolean).join(' ')} />;
}
