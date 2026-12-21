import { useState } from 'react';

export function useLaboratoryInput<T>(laboratory: boolean, initial: T | (() => T), testValue: T | (() => T)) {
  const teacher = useState(initial);
  const experiment = useState(testValue);
  const [value, setValue] = laboratory ? experiment : teacher;
  return [value, setValue, teacher[0]] as const;
}
