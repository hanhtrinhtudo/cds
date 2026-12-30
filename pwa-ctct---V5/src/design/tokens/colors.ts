export const colors = {
  brand: {
    primary: "#2F5233",
    primaryDark: "#234026",
    primaryLight: "#527A55",
    gold: "#FFD966",
    goldSoft: "#FFF1C7"
  },
  semantic: {
    success: "#15803D",
    successSoft: "#ECFDF3",
    warning: "#B45309",
    warningSoft: "#FFF7ED",
    danger: "#B91C1C",
    dangerSoft: "#FEF2F2",
    info: "#1D4ED8",
    infoSoft: "#EFF6FF",
    // Chu trang thai tren nen mem (tuong phan >= 4,5:1 o che do sang;
    // che do toi dung ban sang hon trong index.css).
    successText: "#15803D",
    warningText: "#B45309",
    dangerText: "#B91C1C",
    infoText: "#1D4ED8",
    successBorder: "#BBF7D0",
    warningBorder: "#FED7AA",
    dangerBorder: "#FECACA",
    infoBorder: "#BFDBFE",
    brandPrimaryText: "#234026",
    brassText: "#7C6234"
  },
  neutral: {
    background: "#F4F6F3",
    surface: "#FFFFFF",
    surfaceSoft: "#F6F8F5",
    section: "#FFFFFF",
    textPrimary: "#111827",
    textSecondary: "#3F3F46",
    textMuted: "#5F6B7D",
    border: "#D9E0D7",
    borderStrong: "#7E8F7B",
    divider: "#E3E8E1"
  },
  state: {
    hover: "rgba(47, 82, 51, 0.08)",
    pressed: "rgba(47, 82, 51, 0.14)",
    disabled: "rgba(100, 116, 139, 0.38)",
    selected: "rgba(47, 82, 51, 0.12)"
  }
} as const;

export type ColorTokens = typeof colors;
