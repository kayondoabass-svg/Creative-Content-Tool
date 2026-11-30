import type { ReactNode } from "react";

interface AuthenticatedAppShellLayoutProps {
  header: ReactNode;
  children: ReactNode;
}

/**
 * The authenticated app has one vertical scrollport below its fixed header.
 * Keeping the scroll geometry here makes the footer part of the same natural
 * document flow as the workspace, rather than a clipped viewport-height pane.
 */
export function AuthenticatedAppShellLayout({
  header,
  children,
}: AuthenticatedAppShellLayoutProps) {
  return (
    <div
      className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-background"
      data-testid="authenticated-app-shell"
    >
      {header}
      <main
        className="min-h-0 flex-1 overflow-y-auto"
        data-testid="authenticated-app-scrollport"
      >
        {children}
      </main>
    </div>
  );
}
