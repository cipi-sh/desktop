import animate from "tailwindcss-animate";

/** shadcn-vue token-based config. Colours resolve to CSS variables defined in
 *  src/style.css (light + .dark). @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{vue,ts}"],
  theme: {
    // Tailwind's own steps plus the 80px the area rail takes, so a page folds
    // when its own room runs out. Keep `xl` equal to `WIDE_QUERY`.
    screens: { sm: "720px", md: "848px", lg: "1104px", xl: "1360px", "2xl": "1616px" },
    // Sharp corners and no shadows: the geometry of Cipi's mark. A menu or a
    // dialog is told by its border. `window` follows the native window's
    // outline and `circle` is for the few things that really are round.
    borderRadius: {
      none: "0",
      sm: "0",
      DEFAULT: "0",
      md: "0",
      lg: "0",
      xl: "0",
      "2xl": "0",
      full: "0",
      window: "var(--window-radius)",
      circle: "9999px",
    },
    boxShadow: { none: "none", sm: "none", DEFAULT: "none", md: "none", lg: "none", xl: "none", "2xl": "none" },
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      fontFamily: {
        display: ['"Schibsted Grotesk"', "system-ui", "sans-serif"],
        sans: ['"Schibsted Grotesk"', "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "Roboto", "sans-serif"],
        // Anything a developer types: domains, paths, ports, versions, commands.
        mono: ['"JetBrains Mono"', "ui-monospace", '"SF Mono"', "Menlo", "Consolas", "monospace"],
      },
      colors: {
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
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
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
        // The accent for text, icons and focus. See style.css.
        brand: {
          DEFAULT: "hsl(var(--brand))",
          foreground: "hsl(var(--brand-foreground))",
        },
        // Semantic status colours used by StatusPill / badges.
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
        },
        // Lime itself: what is live. Never text on a light surface.
        live: "hsl(var(--live))",
        rail: {
          DEFAULT: "hsl(var(--rail))",
          foreground: "hsl(var(--rail-foreground))",
        },
        terminal: {
          DEFAULT: "hsl(var(--terminal))",
          foreground: "hsl(var(--terminal-foreground))",
        },
        // Sidebar background, active nav row, and the quietest text.
        sidebar: "hsl(var(--sidebar))",
        selected: "hsl(var(--selected))",
        faint: "hsl(var(--faint))",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        spin: {
          to: { transform: "rotate(360deg)" },
        },
      },
      animation: {
        "fade-in": "fade-in 0.12s ease-out",
        spin: "spin 0.8s linear infinite",
      },
    },
  },
  plugins: [
    animate,
    // Windows that are not tall: the default one, and the smallest.
    ({ addVariant }) => {
      addVariant("short", "@media (max-height: 920px)");
      addVariant("tiny", "@media (max-height: 800px)");
    },
  ],
};
