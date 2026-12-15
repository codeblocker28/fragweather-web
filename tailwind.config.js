/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Mist & Slate tokens mirrored from the Android app (Theme.kt)
        mist: '#EEF1F8',
        ice: '#DCE3F5',
        pilltrack: '#E3E7F2',
        slateindigo: '#3B5284',
        ink: '#14171F',
        secondary: '#5A6275',
      },
    },
  },
  plugins: [],
};
