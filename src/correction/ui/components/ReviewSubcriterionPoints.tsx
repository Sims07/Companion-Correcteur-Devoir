import { useId, useState } from 'react';
import { TextInput } from '../../../shared/ui/design-system/index.ts';
import type { SubcriterionProposal } from '../../domain/grading.ts';

interface Props {
  item: SubcriterionProposal;
  disabled: boolean;
  onChange: (value: number) => void;
}

export function ReviewSubcriterionPoints({ item, disabled, onChange }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const pending = item.assessmentStatus === 'not-evaluated';
  return <div className="review-subcriterion-score">
    <label htmlFor={id}>{item.title}</label>
    <div>
      <TextInput id={id} type="number" step="0.001" min={0} max={item.maxPoints} disabled={disabled}
        aria-describedby={id + '-max'} aria-invalid={invalid || undefined}
        value={draft ?? (pending ? '' : item.points)} placeholder={pending ? 'À noter' : undefined}
        onChange={event => {
          const field = event.currentTarget;
          setDraft(field.value);
          const valid = Number.isFinite(field.valueAsNumber) && field.validity.valid;
          setInvalid(!valid && (field.value !== '' || field.validity.badInput));
          if (valid) onChange(field.valueAsNumber);
        }}
        onBlur={() => { setDraft(undefined); setInvalid(false); }} />
      <small id={id + '-max'}> / {item.maxPoints.toLocaleString('fr-FR')} pt</small>
    </div>
    {invalid && <small role="status">Saisissez entre 0 et {item.maxPoints.toLocaleString('fr-FR')} pt (trois décimales au plus).</small>}
  </div>;
}
