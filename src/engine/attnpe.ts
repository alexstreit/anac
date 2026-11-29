/**
 * Automatic (non-interactive) attack resolution used by the computer empires.
 *
 * Translated from ATTNPE.PAS. API STUB: signatures are final, bodies are not yet translated.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * The {$IFDEF Debug} window/ReadLn code is not compiled in the original
 * ({DEFINE Debug} is a comment) and is not ported; the unit has no other
 * screen output.
 */
import { IDNumber, Index } from './types';
import { AttackIntentionTypes, AttackResultTypes } from './attack';

/**
 * Pascal: PROCEDURE NPEAttack(FltID,Target: IDNumber; Intent: AttackIntentionTypes;
 *                             RetrIndex: Index; VAR Result: AttackResultTypes);
 *
 * Fleet `fltID` attacks `target` (planet, starbase, fleet, construction site
 * or stargate) to completion with the given intent; casualties are applied to
 * both sides and ResolveAttack is called. The attacking fleet may be destroyed.
 *
 * VAR mapping: Result is output only → RETURN VALUE.
 * PASCAL-BUG: if the target is none of Pln/Base/Flt/Con/Gate the Pascal leaves
 * Result unassigned; the port returns NoART.
 */
export function npeAttack(
  fltID: IDNumber,
  target: IDNumber,
  intent: AttackIntentionTypes,
  retrIndex: Index,
): AttackResultTypes {
  void fltID; void target; void intent; void retrIndex;
  throw new Error('not implemented: npeAttack');
}
