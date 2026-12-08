import { recordKey, type Session } from '@portfolio/mobile';

export const sessionKey = 'rayon.human-session';
export const localKey = (session: Session, ...parts: string[]) => recordKey('rayon', session, ...parts);
