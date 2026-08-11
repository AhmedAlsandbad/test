import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef7f4', 100: '#d6ebe4', 200: '#aed7c9',
          300: '#7dbcaa', 400: '#4d9c88', 500: '#2f7d6b',
          600: '#236355', 700: '#1d4f45', 800: '#183f38', 900: '#13322d',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config;
