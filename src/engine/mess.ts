/**
 * Messages between empires.
 *
 * Translated from MESS.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * Data: the Pascal interface variable `MessageList` (doubly linked list) is
 * `G.messageList`, in list order: index 0 is the list head. New messages are
 * inserted at the HEAD (`unshift`), so index 0 is the most recent message.
 * `MessageRecordPtr` is a live reference to an element of `G.messageList`.
 * `MessageArray` (ARRAY [1..20] OF MessageRecordPtr) + count is a 0-based
 * `MessageRecord[]` whose length is the count.
 *
 * Not ported: LoadMessageData / SaveMessageData (file I/O; saving serialises G).
 */
import { G } from './state';
import { lesserInt, rnd, round, setEq, setOf, sqr, subset } from './int';
import { distance } from './misc';
import { getCapital, getCoord } from './primintr';
import { addNews, MessI, MessR } from './news';
import {
  Empire, EmpireSet, IDNumber, MessageRecord, TextStructure,
  Empire1, Empire8, EmptyQuadrant, Limbo, Pln, id, loc,
} from './types';

export type { MessageRecord } from './types';

/** Pascal `MessageArray`: 0-based here, length = number of messages. */
export type MessageArray = MessageRecord[];

/** `PROCEDURE DeleteAllMessages` — empties G.messageList. */
export function deleteAllMessages(): void {
  G.messageList.length = 0;
}

/** `PROCEDURE DeleteReadMessages` — removes every message whose `read` flag is set (order of the rest preserved). */
export function deleteReadMessages(): void {
  const list = G.messageList;
  let kept = 0;
  for (let i = 0; i < list.length; i++) {
    if (!list[i].read) list[kept++] = list[i];
  }
  list.length = kept;
}

/**
 * `PROCEDURE GetMessages(Emp: Empire; VAR NoOfMessages: Word; VAR Messages: MessageArray)` — all
 * messages addressed to emp, in list order (most recent first).
 * Both VARs are outputs → returned as ONE new 0-based array (length = NoOfMessages) whose elements
 * are LIVE references to the records in G.messageList (pass them to setMessageRead).
 * The Pascal array holds at most 20 pointers (and overflows beyond that); the port has no limit.
 */
export function getMessages(emp: Empire): MessageArray {
  const messages: MessageArray = [];
  for (const nextMess of G.messageList) {
    if (nextMess.recipient.has(emp)) messages.push(nextMess);
  }
  return messages;
}

/**
 * Pascal InterceptMessage: `interceptor`'s world `obj` picks up a garbled copy of the message
 * `emp` sent. The first line is copied intact; in every other line longer than 5 characters
 * up to 7 runs of characters are replaced by dots. `messageText` is not modified.
 */
function interceptMessage(emp: Empire, interceptor: Empire, obj: IDNumber, messageText: TextStructure): void {
  const garbledText: TextStructure = [messageText[0]];
  for (let l = 1; l < messageText.length; l++) {
    // (The Pascal calls InsertLine(MessageText,GarbLine): the line is correctly linked into the
    // garbled text, but the line COUNT of the caller's text is bumped instead. Not observable here.)
    const temp = messageText[l].split('');
    const len = temp.length;
    if (len > 5) {
      const runs = rnd(0, 7);
      for (let i = 1; i <= runs; i++) {
        const startGarb = rnd(1, len - 5);
        const maxLen = lesserInt(1 + len - startGarb, 10);
        const endGarb = startGarb + rnd(1, maxLen);
        for (let j = startGarb; j <= endGarb; j++) {
          // PORT-GUARD: j can reach len+1; the Pascal then writes one character past the end of
          // the string (invisible, the length byte is unchanged).
          if (j <= len) temp[j - 1] = '.';
        }
      }
    }
    garbledText.push(temp.join(''));
  }

  G.messageList.unshift({
    sender: emp,
    recipient: new Set([interceptor]),
    readBy: new Set(),
    read: false,
    intercepted: true,
    mesText: garbledText,
  });

  addNews(interceptor, MessI, loc(Limbo, obj), emp, 0, 0);
}

/**
 * `PROCEDURE SendMessage(Emp: Empire; Empires: EmpireSet; VAR MessageText: TextStructure)` — adds a
 * message from emp to `empires` at the head of the list, sends MessR news to the recipients and
 * lets other empires' planets intercept (garbled copies + MessI news; draws random numbers).
 * VAR MessageText is an input: the message stores a COPY of the lines (`messageText.slice()`), and
 * `messageText` is not modified. (The Pascal shares the line list with the caller and, through an
 * InsertLine slip in InterceptMessage, bumps the caller's line count; neither is observable here.)
 * A COPY of `empires` is stored as the recipient set.
 */
export function sendMessage(emp: Empire, empires: EmpireSet, messageText: TextStructure): void {
  // PORT-GUARD: a Pascal text always has at least one line.
  const text: TextStructure = messageText.length > 0 ? messageText.slice() : [''];

  G.messageList.unshift({
    sender: emp,
    recipient: new Set(empires),
    readBy: new Set(),
    read: false,
    intercepted: false,
    mesText: text,
  });

  // PASCAL-BUG: TargetEmp is left uninitialised when no empire Empire1..Empire8 is in Empires;
  // Empire1 stands in for the garbage value here.
  let targetEmp: Empire = Empire1;
  for (let empI = Empire1; empI <= Empire8; empI++) {
    if (empires.has(empI)) targetEmp = empI;
  }

  const capID = getCapital(targetEmp);
  const sendXY = getCoord(capID);
  let noOfIntercepts = 0;
  const locn = loc(Limbo, EmptyQuadrant);
  const onlySender = setEq(empires, setOf(emp));
  for (let empI = Empire1; empI <= Empire8; empI++) {
    if (empires.has(empI)) {
      addNews(empI, MessR, locn, emp, 0, 0);
    } else if (empI !== emp && noOfIntercepts <= 5 && !onlySender) {
      // Note: the limit of intercepts is only checked once per empire, not per planet.
      for (let j = 1; j <= G.noOfPlanets; j++) {
        if (G.setOfPlanetsOf[empI].has(j)) {
          const obj = id(Pln, j);
          const intXY = getCoord(obj);
          const chanceToIntercept = round((1 / sqr(distance(sendXY, intXY))) * 150);
          if (rnd(1, 100) <= chanceToIntercept) {
            interceptMessage(emp, empI, obj, text);
            noOfIntercepts++;
          }
        }
      }
    }
  }
}

/**
 * `PROCEDURE SetMessageRead(Emp: Empire; Mess: MessageRecordPtr)` — marks the message as read by emp;
 * sets `read` once every recipient has read it. Mutates `mess` (an element of G.messageList) in place.
 */
export function setMessageRead(emp: Empire, mess: MessageRecord): void {
  mess.readBy.add(emp);
  if (subset(mess.recipient, mess.readBy)) mess.read = true;
}
