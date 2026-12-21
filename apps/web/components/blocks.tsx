/** The letters of a course as solid blocks. The name is always written beside them, so screen readers skip the picture. */
export function Blocks({ code, size = '4rem' }: { code: string; size?: string }) {
  // A long name gets smaller blocks, so that it stays on one line.
  return (
    <div className="blocks" aria-hidden="true" style={{ fontSize: code.length > 5 ? `calc(${size} * ${(5 / code.length).toFixed(2)})` : size }} key={code}>
      {[...code].map((c, i) => <div key={i} className="block" style={{ '--i': i } as React.CSSProperties}><i><span>{c}</span></i><i><span>{c}</span></i><i /></div>)}
    </div>
  );
}
