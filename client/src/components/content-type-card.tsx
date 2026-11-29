import { Card } from "@/components/ui/card";
import { LucideIcon } from "lucide-react";
import type { KeyboardEvent } from "react";

interface ContentTypeCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  color: string;
  isSelected: boolean;
  onClick: () => void;
  testId: string;
  remaining?: number;
  disabled?: boolean;
  status?: string;
}

export function ContentTypeCard({
  icon: Icon,
  title,
  description,
  color,
  isSelected,
  onClick,
  testId,
  remaining,
  disabled = false,
  status,
}: ContentTypeCardProps) {
  const showLowCredit = typeof remaining === "number" && remaining <= 1;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    onClick();
  };

  return (
    <Card
      onClick={disabled ? undefined : onClick}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      data-testid={testId}
      className={`
        relative flex h-full min-h-[184px] flex-col p-4 text-left
        transition-all duration-200 focus-visible:outline-none focus-visible:ring-2
        focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background
        ${disabled ? "cursor-not-allowed opacity-65" : "cursor-pointer hover-elevate"}
        ${isSelected ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}
      `}
    >
      {showLowCredit && (
        <span
          data-testid={`badge-low-credit-${testId}`}
          className="absolute -top-1.5 -right-1.5 z-10 rounded-full bg-amber-500 text-white text-[9px] font-bold px-1.5 py-0.5 leading-none shadow"
        >
          {remaining === 0 ? "0 left" : "1 left"}
        </span>
      )}
      {status && (
        <span className="absolute right-3 top-3 max-w-16 rounded-lg border border-muted-foreground/20 bg-muted px-2 py-0.5 text-center text-[10px] font-medium leading-3 text-muted-foreground">
          {status}
        </span>
      )}
      <div className="flex h-full flex-col items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${color}`}
        >
          <Icon className={`h-5 w-5 ${color === "bg-primary" ? "text-primary-foreground" : "text-white"}`} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 min-h-10 font-semibold text-sm leading-5">{title}</h3>
          <p className="mt-1 line-clamp-3 min-h-12 text-xs leading-4 text-muted-foreground">
            {description}
          </p>
        </div>
      </div>
    </Card>
  );
}
