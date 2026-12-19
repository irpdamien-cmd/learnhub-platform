/** The letters of a course as solid blocks. The name is always written beside them, so screen readers skip the picture. */
export function Blocks({ code, size = '4rem' }: { code: string; size?: string }) {
  return (
    <div className="blocks" aria-hidden="true" style={{ fontSize: size }} key={code}>
      {[...code].slice(0, 5).map((c, i) => <div key={i} className="block" style={{ '--i': i } as React.CSSProperties}><i><span>{c}</span></i><i><span>{c}</span></i><i /></div>)}
    </div>
  );
}
