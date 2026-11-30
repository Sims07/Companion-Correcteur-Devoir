import './AiConfigurationFields.css';

export function ConfigurationToggle({ id, label, description, checked, state, disabled, onChange }: {
  id: string; label: string; description: string; checked: boolean; state?: string; disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="ai-config-toggle" htmlFor={id}>
    <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled}
      aria-label={label} aria-describedby={id + '-help'} onChange={event => onChange(event.target.checked)} />
    <span><strong>{label}</strong> <small className="ai-config-toggle-state">{state ?? (checked ? 'Activé' : 'Désactivé')}</small>
      <small id={id + '-help'}>{description}</small>
    </span>
  </label>;
}
