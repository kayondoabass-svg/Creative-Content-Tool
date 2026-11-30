import type { ReactNode } from "react";

interface AuthenticatedAppShellLayoutProps {
  header: ReactNode;
  children: ReactNode;
  naturalDocumentFlow?: boolean;
}

/**
 * Most authenticated workspaces use a bounded scrollport below the header.
 * Home opts into document flow so its footer follows the full workspace and
 * scrolls naturally with the page without changing editor route geometry.
 */
export function AuthenticatedAppShellLayout({
  header,
  children,
  naturalDocumentFlow = false,
}: AuthenticatedAppShellLayoutProps) {
  if (naturalDocumentFlow) {
    return (
      <div
        className="flex min-h-[100dvh] w-full flex-col bg-background"
        data-testid="authenticated-app-shell"
        data-layout-flow="document"
      >
        {header}
        <main
          className="flex w-full flex-1 flex-col"
          data-testid="authenticated-app-scrollport"
          data-layout-scroll="document"
        >
          {children}
        </main>
      </div>
    );
  }

  return (
    <div
      className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-background"
      data-testid="authenticated-app-shell"
      data-layout-flow="internal"
    >
      {header}
      <main
        className="min-h-0 flex-1 overflow-y-auto"
        data-testid="authenticated-app-scrollport"
        data-layout-scroll="internal"
      >
        {children}
      </main>
    </div>
  );
}
