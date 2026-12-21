'use client';
import { LEARNERS } from '@/lib/prices';

/** The first question: the answer decides the courses, the papers and the price. */
export function Who({ value, onChange }: { value: string; onChange: (type: string) => void }) {
  return (
    <fieldset className="who wide"><legend>Who is joining LearnHub?</legend>
      {LEARNERS.map(([type, name, about]) => (
        <label key={type}><input type="radio" name="learnerType" value={type} required checked={value === type} onChange={() => onChange(type)} /><span><strong>{name}</strong><small>{about}</small></span></label>
      ))}
    </fieldset>
  );
}
