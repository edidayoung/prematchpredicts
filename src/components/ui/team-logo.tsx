import { useState } from "react";
import { Shield } from "lucide-react";

interface TeamLogoProps {
  src?: string | null;
  alt: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function TeamLogo({ src, alt, size = "md", className = "" }: TeamLogoProps) {
  const [hasError, setHasError] = useState(false);

  const sizeClasses = {
    sm: "h-6 w-6",
    md: "h-8 w-8",
    lg: "h-10 w-10",
  };

  const iconSizes = {
    sm: 16,
    md: 20,
    lg: 24,
  };

  // If no src or error loading, show fallback
  if (!src || hasError) {
    return (
      <div
        className={`${sizeClasses[size]} rounded-full bg-secondary/60 flex items-center justify-center ${className}`}
        title={alt}
      >
        <Shield className="text-muted-foreground" size={iconSizes[size]} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={`${sizeClasses[size]} rounded-full object-cover bg-secondary/20 ${className}`}
      onError={() => setHasError(true)}
      loading="lazy"
    />
  );
}
