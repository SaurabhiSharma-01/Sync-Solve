/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Source Serif 4"', "Georgia", "Cambria", "serif"],
        sans: ['"Inter"', "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      colors: {
        paper: "#F4EFE6",
        card: "#FFFFFF",
        ink: "#1F1B16",
        muted: "#6B6358",
        manila: "#E3D3AE",
        line: "#D9D0BF",
        alert: "#B3261E",
        ok: "#2F6B3F",
        warn: "#B7791F",
      },
      borderRadius: {
        card: "12px",
      },
      boxShadow: {
        paper: "0 1px 2px rgba(31, 27, 22, 0.06), 0 4px 12px rgba(31, 27, 22, 0.04)",
      },
    },
  },
  plugins: [],
};
