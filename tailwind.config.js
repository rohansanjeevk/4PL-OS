/** @type {import('tailwindcss').Config} */
// A token as a Tailwind colour. A bare "var(--ink)" makes `bg-ink/70` produce no rule at all, so a bar or tint with an
// opacity came out blank; this mixes the token with transparent when a class asks for an opacity.
const c = (token) => ({ opacityValue: o }) => (o === undefined || String(o).startsWith("var(") ? `var(${token})` : `color-mix(in srgb, var(${token}) ${Number(o) * 100}%, transparent)`);

module.exports = {
  darkMode: ["class"],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: c("--bg"), panel: c("--panel"), raise: c("--raise"), ink: c("--ink"), faint: c("--faint"),
        line: c("--line"), line2: c("--line2"), sel: c("--sel"), hover: c("--hover"), rail: c("--rail"), railink: c("--railink"),
        amber: c("--amber"), amberbg: c("--amberbg"), red: c("--red"), redbg: c("--redbg"), ok: c("--ok"), okbg: c("--okbg"), ai: c("--ai"), aibg: c("--aibg"),
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        // the app's grey for secondary text. --muted holds a whole colour, so hsl(var(--muted)) is invalid and
        // the browser drops it: secondary text then shows in full ink (#807)
        muted: "var(--muted)",
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      // the type scale (docs/DESIGN.md): size and line height together
      fontSize: {
        label: ["11px", "15px"], small: ["12px", "17px"], body: ["13px", "19px"], section: ["15px", "20px"], page: ["20px", "26px"], figure: ["24px", "26px"], display: ["32px", "38px"],
      },
      boxShadow: { rest: "var(--shadow-rest)", lift: "var(--shadow-lift)", float: "var(--shadow-float)" },
      // motion (docs/DESIGN.md, Motion)
      transitionDuration: { quick: "var(--t-quick)", base: "var(--t-base)", slow: "var(--t-slow)" },
      transitionTimingFunction: { enter: "var(--ease-enter)", move: "var(--ease-move)" },
      borderRadius: {
        control: "var(--r-control)", card: "var(--r-card)", label: "var(--r-label)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        // the keyframes are in src/index.css
        grow: "grow-in calc(var(--t-slow) * 2) var(--ease-move) backwards",
        fade: "fade-in var(--t-quick) backwards",
        rise: "rise-in var(--t-base) var(--ease-enter) backwards",
        pop: "pop-in var(--t-base) var(--ease-enter) backwards",
        draw: "draw-in calc(var(--t-slow) * 2) var(--ease-move) backwards",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
}
