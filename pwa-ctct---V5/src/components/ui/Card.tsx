import React from "react";

export type CardVariant = "default" | "compact" | "elevated" | "flat" | "interactive";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
}

const variantClass: Record<CardVariant, string> = {
  default: "app-card motion-card",
  compact: "app-card-compact motion-card",
  elevated: "app-card app-shadow-medium motion-card",
  flat: "app-surface shadow-none",
  interactive: "app-interactive-item motion-card"
};

function Root({ variant = "default", className = "", ...props }: CardProps) {
  return <div {...props} className={[variantClass[variant], className].filter(Boolean).join(" ")} />;
}

function Header({ className = "", ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={["px-4 pt-4 pb-2 lg:px-5 lg:pt-5", className].filter(Boolean).join(" ")} />;
}

function Body({ className = "", ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={["p-4 lg:p-5", className].filter(Boolean).join(" ")} />;
}

function Footer({ className = "", ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={["px-4 pt-2 pb-4 lg:px-5 lg:pb-5", className].filter(Boolean).join(" ")} />;
}

export const Card = Object.assign(Root, { Header, Body, Footer });
export default Card;
