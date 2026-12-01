// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { Switch } from '../../src/shared/ui/design-system/index.ts';
import { ConfigurationToggle } from '../../src/shared/ui/components/ConfigurationToggle.tsx';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('shared switch', () => {
  it('preserves native label activation and the disabled state', () => {
    const node = document.createElement('div');
    document.body.append(node);
    const root = createRoot(node);
    const onChange = vi.fn();
    try {
      act(() => root.render(<label htmlFor="test-switch"><Switch id="test-switch" onChange={onChange} /> Mode Laboratoire</label>));
      const input = node.querySelector<HTMLInputElement>('input[role="switch"]')!;
      expect(input.type).toBe('checkbox');
      expect(input.checked).toBe(false);
      act(() => node.querySelector('label')!.click());
      expect(input.checked).toBe(true);
      expect(onChange).toHaveBeenCalledTimes(1);
      act(() => root.render(<label htmlFor="test-switch"><Switch id="test-switch" disabled onChange={onChange} /> Mode Laboratoire</label>));
      act(() => input.click());
      expect(input.disabled).toBe(true);
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally { act(() => root.unmount()); node.remove(); }
  });

  it('keeps configuration state and help associated with the control', () => {
    const node = document.createElement('div');
    document.body.append(node);
    const root = createRoot(node);
    function Example() {
      const [checked, setChecked] = useState(false);
      return <ConfigurationToggle id="test-config" label="Zoom intelligent" description="Aide" checked={checked} onChange={setChecked} />;
    }
    try {
      act(() => root.render(<Example />));
      const input = node.querySelector<HTMLInputElement>('input[role="switch"]')!;
      expect(input.getAttribute('aria-describedby')).toBe('test-config-help');
      expect(node.querySelector('#test-config-help')?.textContent).toBe('Aide');
      expect(node.textContent).toContain('Désactivé');
      act(() => input.click());
      expect(input.checked).toBe(true);
      expect(node.textContent).toContain('Activé');
    } finally { act(() => root.unmount()); node.remove(); }
  });
});
