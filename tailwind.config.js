/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: { sans: ['"Segoe UI"', 'system-ui', 'Arial', 'sans-serif'] },
      boxShadow: { sm: '0 1px 3px #123b2d06', md: '0 5px 14px #123b2d0c' },
      colors: {
        slate: {50:'#f6f8f5',100:'#edf2ef',200:'#dce5df',300:'#c0d0c8',400:'#829c92',500:'#566f66',600:'#465f57',700:'#344d46',800:'#233e37',900:'#132f29',950:'#0c231e'},
        blue: {50:'#ebf6f1',100:'#d3eee3',200:'#ace3cd',300:'#7ed0b0',400:'#48b596',500:'#198568',600:'#116759',700:'#0c564a',800:'#10473f',900:'#103b34',950:'#092e28'},
        brand: {
          50: '#f0f7ff',
          100: '#e0effe',
          200: '#bae0fd',
          300: '#7cc8fc',
          400: '#36abfa',
          500: '#0c8ee9',
          600: '#0270c7',
          700: '#0359a2',
          800: '#074c85',
          900: '#0c406e',
          950: '#082849',
        },
        emerald: {
          50: '#ecfdf5',
          500: '#10b981',
          600: '#059669',
        },
        amber: {
          50: '#fffbeb',
          500: '#f59e0b',
          600: '#d97706',
        }
      },
    },
  },
  plugins: [
    function nightPalette({ addBase, theme }) {
      const styles = {};
      for (const hue of ['blue','emerald','amber','rose','red','orange','indigo','purple','green','teal','cyan','sky','violet','yellow']) {
        const palette = theme('colors.' + hue);
        for (const shade of [50, 100, 200]) {
          styles['html.dark .bg-' + hue + '-' + shade] = { backgroundColor: palette[950] };
          styles['html.dark .border-' + hue + '-' + shade] = { borderColor: palette[800] };
        }
        for (const shade of [500, 600, 700, 800, 900, 950]) {
          styles['html.dark .text-' + hue + '-' + shade] = { color: palette[shade >= 800 ? 100 : 300] };
        }
      }
      addBase(styles);
    },
  ],
};
