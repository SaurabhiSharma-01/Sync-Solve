/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
      },
      colors: {
        noir: {
          950: "#07090e",
          900: "#0b0e14",
          850: "#10141d",
          800: "#151b26",
          700: "#202938",
          600: "#2e3a50",
        },
        string: "#ef4444",
      },
    },
  },
  plugins: [],
};
