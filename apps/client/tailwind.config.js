/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        gold: {
          50:  '#fdf9ef',
          100: '#f9f0d4',
          200: '#f1ddaa',
          300: '#e8c575',
          400: '#deaf4d',
          500: '#c4973a',
          600: '#a97c2e',
          700: '#8a6128',
          800: '#6f4d25',
          900: '#5a3e21',
        },
        dark: {
          900: '#120c05',
          800: '#1e1408',
          700: '#2c1e0c',
          600: '#3d2b10',
        },
      },
      fontFamily: {
        sans: ['DM Sans', 'system-ui', 'sans-serif'],
        mono: ['DM Mono', 'monospace'],
      },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
    require('@tailwindcss/typography'),
  ],
};
