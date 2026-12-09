import type { Config } from "tailwindcss";

/**
 * LerMao design system (Hi Sweetie Việt Nam).
 * Giữ nguyên tên token cũ để không phải sửa className hàng loạt; chỉ đổi giá trị.
 * - brand        → accent xanh trời #5fb7f4 (nút chính, trạng thái chọn). Chữ trên nền này dùng navy/ink, không dùng trắng.
 * - brand-teal   → navy #162d3c (tiêu đề, chữ đậm, nền thanh điều hướng).
 * - brand-gold   → vàng huy hiệu #f6b31f (chỉ làm nền/mảng màu, chữ trên đó dùng navy).
 * - crimson      → đỏ mũ Gấu LerMao, chỉ dùng cho mảng chiến dịch/landing.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#5FB7F4",
          primary: "#5FB7F4",
          accent: "#47A6EA",
          teal: "#162D3C",
          gold: "#F6B31F",
          "gold-dark": "#6B4600",
          "gold-soft": "rgba(246, 179, 31, 0.16)",
          link: "#005A9F",
        },
        navy: { DEFAULT: "#162D3C", 2: "#21405A", 3: "#2C4659" },
        crimson: "#DD2746",
        lermao: {
          gold: "#F6B31F",
          teal: "#056B73",
          tan: "#A7785D",
        },
        surface: "#FFFFFF",
        "surface-muted": "#F5F5F5",
        ink: "#000000",
        muted: "#4A5863",
        line: "#DBDBDB",
        "border-strong": "#8C9AA4",
        success: "#1F7A4A",
        "success-soft": "rgba(46, 139, 87, 0.12)",
        "success-border": "rgba(46, 139, 87, 0.35)",
        warning: "#8A5A00",
        error: "#C8334A",
        text: {
          primary: "#000000",
          secondary: "#4A5863",
          muted: "#4A5863",
        },
        // Ghi đè các sắc cyan mặc định đang dùng cho nền "đang chọn"/VIP thành tông xanh trời LerMao.
        cyan: {
          soft: "#BFE2FB",
          pale: "#DCEFFF",
          bg: "#EEF7FE",
          50: "#EEF7FE",
          100: "#DCEFFF",
          200: "#BFE2FB",
          300: "#8FCBF6",
          700: "#005A9F",
          800: "#00406F",
          900: "#00406F",
        },
      },
      // Cỡ chữ nhỏ nhất 13px: desktop đang thu nhỏ 0.9 nên 12px thành 10.8px, khó đọc.
      fontSize: {
        xs: ["0.8125rem", { lineHeight: "1.125rem" }],
      },
      fontFamily: {
        sans: ["Montserrat", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Arial", "sans-serif"],
        heading: ["Montserrat", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Arial", "sans-serif"],
        expressive: ["SVN Cookies", "Montserrat", "cursive"],
      },
      // LerMao: góc bo đăng ký 8px, viền mảnh 1px, chiều sâu bằng viền chứ không bằng bóng.
      borderRadius: { xs: "3px", sm: "5px", md: "8px", lg: "10px", xl: "12px", "2xl": "16px" },
      boxShadow: {
        sm: "0 1px 2px rgba(22, 45, 60, 0.06)",
        DEFAULT: "0 1px 2px rgba(22, 45, 60, 0.08)",
        md: "0 4px 12px rgba(22, 45, 60, 0.10)",
        lg: "0 8px 24px rgba(22, 45, 60, 0.12)",
        xl: "0 12px 32px rgba(22, 45, 60, 0.14)",
        "2xl": "0 20px 48px rgba(22, 45, 60, 0.18)",
      },
    },
  },
  plugins: [],
};
export default config;
