import { CUBO_TENSADO_MODEL } from './cuboTensadoModel';
import type { ArchitecturalMaquetaSpec, MaquetaId } from './maquetaTypes';

/**
 * Central scalable registry of architectural models built from references.
 * Adding a new maqueta only requires creating its spec module and registering it here.
 */
export const MAQUETA_REGISTRY: Record<MaquetaId, ArchitecturalMaquetaSpec> = {
  'cubo-tensado': CUBO_TENSADO_MODEL,
};

export const MAQUETA_ORDER: MaquetaId[] = ['cubo-tensado'];

export function getMaquetaById(id: MaquetaId): ArchitecturalMaquetaSpec {
  return MAQUETA_REGISTRY[id] ?? CUBO_TENSADO_MODEL;
}
