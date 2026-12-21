import { z } from 'zod';
import { LearnerType, type ProgrammeKind } from './generated/prisma/enums.js';

export const LEARNER_TYPES = Object.values(LearnerType);
export const learnerType = z.enum(LearnerType);

export const LEARNER_NAMES: Record<LearnerType, string> = { PRIMARY: 'Primary student', SECONDARY: 'Secondary student', PRIVATE_CANDIDATE: 'Private candidate', PROFESSIONAL: 'Professional' };

/** The courses each kind of learner may choose. */
export const COURSE_KINDS: Record<LearnerType, readonly ProgrammeKind[]> = {
  PRIMARY: ['PRIMARY'],
  SECONDARY: ['O_LEVEL', 'A_LEVEL', 'TVET'],
  PRIVATE_CANDIDATE: ['O_LEVEL', 'A_LEVEL', 'TVET'],
  PROFESSIONAL: ['PROFESSIONAL'],
};
