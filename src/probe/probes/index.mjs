import { CONTRACT_PROBES } from './contract.mjs';
import { ERROR_PROBES } from './errors.mjs';
import { SIZE_PROBES } from './size.mjs';
import { SECURITY_PROBES } from './security.mjs';
import { STABILITY_PROBES } from './stability.mjs';

export const RUNNERS = new Map(
  [...CONTRACT_PROBES, ...ERROR_PROBES, ...SIZE_PROBES, ...SECURITY_PROBES, ...STABILITY_PROBES].map((probe) => [probe.id, probe.run.bind(probe)]),
);
