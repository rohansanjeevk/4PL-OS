/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: "var(--bg)", panel: "var(--panel)", raise: "var(--raise)", ink: "var(--ink)", faint: "var(--faint)",
        line: "var(--line)", line2: "var(--line2)", sel: "var(--sel)", hover: "var(--hover)", rail: "var(--rail)", railink: "var(--railink)",
        amber: "var(--amber)", amberbg: "var(--amberbg)", red: "var(--red)", redbg: "var(--redbg)", ok: "var(--ok)", okbg: "var(--okbg)", ai: "var(--ai)", aibg: "var(--aibg)",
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
        label: ["11px", "15px"], small: ["12px", "17px"], body: ["13px", "19px"], section: ["15px", "20px"], page: ["20px", "26px"], figure: ["24px", "26px"],
      },
      boxShadow: { rest: "var(--shadow-rest)", float: "var(--shadow-float)" },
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
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
}
