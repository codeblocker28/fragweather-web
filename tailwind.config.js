/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Geist', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['Geist Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Theme tokens resolve through CSS variables (see src/index.css).
        canvas: 'var(--canvas)',
        panel: 'var(--panel)',
        raised: 'var(--raised)',
        overlay: 'var(--overlay)',
        active: 'var(--active)',
        line: 'var(--line)',
        ink: 'var(--ink)',
        sub: 'var(--sub)',
        accent: 'var(--accent)',
        mist: 'var(--mist)',
        // Legacy Mist & Slate names kept for any stray classes.
        ice: 'var(--mist)',
        pilltrack: 'var(--overlay)',
        slateindigo: 'var(--accent)',
        secondary: 'var(--sub)',
      },
      borderRadius: {
        /* Nested math: inner = outer - gap (28 outer, 20 inner cards, 12 chips). */
        outer: '28px',
        card: '20px',
        chip: '12px',
      },
      transitionTimingFunction: {
        studio: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
