export const multimodalPrefixModes = ['parallel', 'first-useful', 'sequential'] as const;
export type MultimodalPrefixMode = typeof multimodalPrefixModes[number];

export function parseMultimodalPrefixMode(value: unknown): MultimodalPrefixMode | undefined {
  return multimodalPrefixModes.find(mode => mode === value);
}

export const sharedParentPrefixMode = 'shared-parent-parallel';
export const multimodalCampaignModes = [...multimodalPrefixModes, sharedParentPrefixMode] as const;
export type MultimodalCampaignMode = typeof multimodalCampaignModes[number];
