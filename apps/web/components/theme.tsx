'use client';
export function ThemeButton() {
  return <button type="button" className="btn quiet" onClick={() => {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', root.dataset.theme);
  }}>Light or dark</button>;
}
