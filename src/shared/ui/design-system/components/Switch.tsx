import type { InputHTMLAttributes } from 'react';

export type SwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role'>;

/** Native binary control; provide an associated label or an accessible name. */
export function Switch(props: SwitchProps) {
  return <input {...props} type="checkbox" role="switch" />;
}
