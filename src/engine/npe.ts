/**
 * Dispatcher for the non-player empires (computer opponents).
 *
 * Translated from NPE.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Each routine dispatches on `G.npeData[emp].typ`:
 *   PirateNPE → npe01, Kingdom1NPE/Kingdom2NPE → npe02, GuardianNPE → npe03,
 *   BerserkerNPE → npe04, anything else → the pirate routines (as in Pascal).
 * The Pascal untyped `Data` pointer is `G.npeData[emp].data`, cast to the
 * record type that matches `typ`.
 *
 * Not ported: LoadNPE / SaveNPE (`VAR GameFile: FILE`; saving is serialising G).
 */
import { Empire } from './types';
import { G, hooks } from './state';
import {
  NPEmpireTypes, PirateNPE, Kingdom1NPE, Kingdom2NPE, BerserkerNPE, GuardianNPE,
  PirateDataRecord, Kingdom1DataRecord, BerserkerDataRecord, GuardianDataRecord,
} from './npetypes';
import { cleanUpPirateNPE, initializePirateNPE, implementPirateNPE } from './npe01'; // pirate empire
import { cleanUpKingdomNPE, initializeKingdom1NPE, initializeKingdom2NPE, implementKingdom1NPE } from './npe02'; // kingdom empire
import { cleanUpGuardianNPE, initializeGuardianNPE, implementGuardianNPE } from './npe03'; // guardian empire
import { cleanUpBerserkerNPE, initializeBerserkerNPE, implementBerserkerNPE } from './npe04'; // berserker empire

/**
 * Pascal: PROCEDURE CleanUpNPE(Emp: Empire);
 *
 * Releases the NPE data of `emp`. Pascal Dispose()s the record and leaves the
 * pointer dangling; the port calls the per-type cleanUp (a no-op) and sets
 * `G.npeData[emp].data = null` (typ is left unchanged, as in Pascal).
 */
export function cleanUpNPE(emp: Empire): void {
  const rec = G.npeData[emp];
  switch (rec.typ) {
    case PirateNPE:
      cleanUpPirateNPE(rec.data as PirateDataRecord | null);
      break;
    case Kingdom1NPE:
    case Kingdom2NPE:
      cleanUpKingdomNPE(rec.data as Kingdom1DataRecord | null);
      break;
    case BerserkerNPE:
      cleanUpBerserkerNPE(rec.data as BerserkerDataRecord | null);
      break;
    case GuardianNPE:
      cleanUpGuardianNPE(rec.data as GuardianDataRecord | null);
      break;
    default:
      // NoNPE and TraderNPE are routed to the pirate code, as in the Pascal ELSE branch.
      cleanUpPirateNPE(rec.data as PirateDataRecord | null);
      break;
  }
  rec.data = null;
}

/**
 * Pascal: PROCEDURE InitializeNPE(Emp: Empire; ETyp: NPEmpireTypes);
 *
 * Makes `emp` a computer empire of type `eTyp`: sets G.npeData[emp].typ and
 * stores the record returned by the per-type initialize in G.npeData[emp].data.
 * The empire must already exist (CreateEmpire) — the initializers set its
 * defense settings and (berserker) look at its starbases.
 */
export function initializeNPE(emp: Empire, eTyp: NPEmpireTypes): void {
  const rec = G.npeData[emp];
  rec.typ = eTyp;
  switch (eTyp) {
    case PirateNPE:
      rec.data = initializePirateNPE(emp);
      break;
    case Kingdom1NPE:
      rec.data = initializeKingdom1NPE(emp);
      break;
    case Kingdom2NPE:
      rec.data = initializeKingdom2NPE(emp);
      break;
    case BerserkerNPE:
      rec.data = initializeBerserkerNPE(emp);
      break;
    case GuardianNPE:
      rec.data = initializeGuardianNPE(emp);
      break;
    default:
      // NoNPE and TraderNPE get pirate data, as in the Pascal ELSE branch.
      rec.data = initializePirateNPE(emp);
      break;
  }
}

/**
 * Pascal: PROCEDURE ImplementNPE(Emp: Empire);
 *
 * Plays one turn for computer empire `emp`.
 * The original clears the screen and shows a window 'Updating Empire <n>...'
 * (n = Ord(Emp)+1) while it runs; the port drops the window and calls
 * `hooks.status('Updating Empire <n>...')` instead.
 */
export function implementNPE(emp: Empire): void {
  hooks.status('Updating Empire ' + String(emp + 1) + '...');
  const rec = G.npeData[emp];
  switch (rec.typ) {
    case PirateNPE:
      implementPirateNPE(emp, rec.data as PirateDataRecord);
      break;
    case Kingdom1NPE:
    case Kingdom2NPE:
      implementKingdom1NPE(emp, rec.data as Kingdom1DataRecord);
      break;
    case BerserkerNPE:
      implementBerserkerNPE(emp, rec.data as BerserkerDataRecord);
      break;
    case GuardianNPE:
      implementGuardianNPE(emp, rec.data as GuardianDataRecord);
      break;
    default:
      // NoNPE and TraderNPE play as pirates, as in the Pascal ELSE branch.
      implementPirateNPE(emp, rec.data as PirateDataRecord);
      break;
  }
}
