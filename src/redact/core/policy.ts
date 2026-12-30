import { ENTITY_LEVELS, type Action, type Destination, type Entity } from './types.ts'

/**
 * - Credentials (C3 in JR/T 0171-2020 §4.2, including card verification codes and expiry dates) and custom
 *   rules marked `block` are masked for the model and block checked tool calls.
 * - Model: everything else is masked at high or medium confidence.
 * - Trusted tools receive real values.
 * - External tools: as for the model, plus low-confidence ID cards.
 */

export function decide(entity: Pick<Entity, 'type' | 'confidence' | 'block'>, destination: Destination): Action {
  if (ENTITY_LEVELS[entity.type] === 'C3' || entity.block === true) {
    return destination === 'model-input' || destination === 'model-history' ? 'mask' : 'block'
  }
  switch (destination) {
    case 'model-input':
    case 'model-history':
      return entity.confidence !== 'low' ? 'mask' : 'keep'
    case 'trusted-tool':
      return 'keep'
    case 'external-tool':
      return entity.confidence !== 'low' || entity.type === 'ID_CARD' ? 'mask' : 'keep'
  }
}
