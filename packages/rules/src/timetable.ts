/** Timetable conflict checks. Times are minutes after midnight, Africa/Kigali. */

export interface Slot {
  /** 1 is Monday, 7 is Sunday. */
  day: number;
  start: number;
  end: number;
}

export interface Lesson extends Slot {
  id: string;
  teacherId: string;
  classId: string;
  roomId?: string;
}

export type ConflictKind = 'INVALID_TIME' | 'TEACHER_BUSY' | 'CLASS_BUSY' | 'ROOM_BUSY' | 'TEACHER_UNAVAILABLE';

export interface Conflict {
  kind: ConflictKind;
  lessonId: string;
  otherLessonId?: string;
}

/** Lessons that only touch (one ends as the next starts) do not overlap. */
export function overlaps(a: Slot, b: Slot): boolean {
  return a.day === b.day && a.start < b.end && b.start < a.end;
}

/** True when the teacher is free for the whole slot, joining back-to-back periods. */
export function isAvailable(slot: Slot, availability: Slot[]): boolean {
  let covered = slot.start;
  const periods = availability.filter((p) => p.day === slot.day).sort((a, b) => a.start - b.start);
  for (const p of periods) {
    if (p.start > covered) break;
    covered = Math.max(covered, p.end);
  }
  return covered >= slot.end;
}

export function findConflicts(lessons: Lesson[], availability: Map<string, Slot[]>): Conflict[] {
  const conflicts: Conflict[] = [];
  lessons.forEach((a, i) => {
    if (!(a.day >= 1 && a.day <= 7 && a.start >= 0 && a.end <= 24 * 60 && a.start < a.end)) {
      conflicts.push({ kind: 'INVALID_TIME', lessonId: a.id });
      return;
    }
    if (!isAvailable(a, availability.get(a.teacherId) ?? [])) {
      conflicts.push({ kind: 'TEACHER_UNAVAILABLE', lessonId: a.id });
    }
    for (const b of lessons.slice(i + 1)) {
      if (!overlaps(a, b)) continue;
      if (a.teacherId === b.teacherId) conflicts.push({ kind: 'TEACHER_BUSY', lessonId: a.id, otherLessonId: b.id });
      if (a.classId === b.classId) conflicts.push({ kind: 'CLASS_BUSY', lessonId: a.id, otherLessonId: b.id });
      if (a.roomId && a.roomId === b.roomId) conflicts.push({ kind: 'ROOM_BUSY', lessonId: a.id, otherLessonId: b.id });
    }
  });
  return conflicts;
}
