import { recordKey, type Session } from '@portfolio/mobile';

export const sessionKey = 'allergen.human-session';
export const localKey = (session: Session, ...parts: string[]) => recordKey('allergen', session, ...parts);
