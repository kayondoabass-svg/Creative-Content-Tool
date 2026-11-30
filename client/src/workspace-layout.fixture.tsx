import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthenticatedAppShellLayout } from "@/components/authenticated-app-shell-layout";
import Home from "@/pages/home";
import "@/i18n";
import "@/index.css";

declare global {
  interface Window {
    __workspaceLayoutResult?: Record<string, unknown>;
  }
}

const params = new URLSearchParams(window.location.search);
const contentLength = params.get("content") === "long" ? "long" : params.get("content") === "minimal" ? "minimal" : "short";
const historyCount = Number(params.get("history") || 0);
const naturalDocumentFlow = params.get("flow") !== "internal";
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

// This isolated fixture mocks local API responses only; application auth
// routes, guards, and session handling are never changed.
const fixtureUser = {
  id: "workspace-layout-fixture",
  email: "layout-fixture@brightboard.test",
  firstName: "Layout",
  lastName: "Fixture",
  profileImageUrl: null,
  subscriptionTier: null,
  subscriptionStatus: null,
  emailVerified: true,
};
// Start with a settled fixture identity so Home cannot remount between the
// scroll operation and measurements when Chromium's virtual clock advances.
queryClient.setQueryData(["/api/auth/me"], fixtureUser);

const fixtureHistory = Array.from({ length: historyCount }, (_, index) => ({
  id: index + 1,
  userId: "workspace-layout-fixture",
  type: "image",
  title: `Classroom resource ${index + 1}`,
  prompt: `A classroom visual about topic ${index + 1}`,
  content: "",
  createdAt: new Date(Date.now() - index * 60_000).toISOString(),
}));

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const rawUrl = typeof input === "string" ? input : input instanceof Request ? input.url : input.href;
  const path = new URL(rawUrl, window.location.href).pathname;
  if (path === "/api/auth/me") {
    return new Response(JSON.stringify({ user: fixtureUser }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (path === "/api/content") {
    return new Response(JSON.stringify(fixtureHistory), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (path === "/api/user/usage") {
    return new Response(JSON.stringify({ isPremium: true, totalGenerations: historyCount }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (path === "/api/catalog/access") {
    return new Response(JSON.stringify({ isOwner: false, permissions: { edit: false }, pendingInvite: false }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  return realFetch(input, init);
};

document.documentElement.dataset.fixtureContent = contentLength;
document.documentElement.dataset.layoutBaseline = params.get("baseline") === "1" ? "true" : "false";
if (params.get("theme") === "dark") document.documentElement.classList.add("dark");

function LayoutFixture() {
  useEffect(() => {
    if (window.matchMedia("(max-width: 1023px)").matches && params.get("mobileHistory") === "1") {
      window.setTimeout(() => {
        document.querySelector<HTMLButtonElement>('[data-testid="button-mobile-history"]')?.click();
      }, 250);
    }

    const measure = () => {
      const shell = document.querySelector<HTMLElement>('[data-testid="authenticated-app-shell"]');
      const scrollport = document.querySelector<HTMLElement>('[data-testid="authenticated-app-scrollport"]');
      const workspace = document.querySelector<HTMLElement>('[data-testid="home-workspace"]');
      const columns = document.querySelector<HTMLElement>('[data-testid="home-workspace-columns"]');
      const footer = document.querySelector<HTMLElement>('[data-testid="home-workspace-footer"]');
      const history = document.querySelector<HTMLElement>('[data-testid="home-workspace-history"]');
      if (!shell || !scrollport || !workspace || !columns || !footer) return;

      const box = (element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        return { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height };
      };
      const mobileHistory = document.querySelector<HTMLElement>('[data-testid="mobile-history"]');
      const historyScroller =
        mobileHistory?.querySelector<HTMLElement>(".overflow-y-auto") ||
        mobileHistory ||
        history?.querySelector<HTMLElement>(".overflow-y-auto");
      const documentFlow = shell.dataset.layoutFlow === "document";
      const pageScroller = documentFlow
        ? document.scrollingElement as HTMLElement
        : scrollport;
      const initialScrollTop = pageScroller.scrollTop;
      pageScroller.scrollTop = pageScroller.scrollHeight;

      // A short timer works in headless virtual-time runs too, where an
      // offscreen animation frame can be suspended indefinitely.
      window.setTimeout(() => {
        const afterScroll = {
          scrollTop: pageScroller.scrollTop,
          scrollHeight: pageScroller.scrollHeight,
          clientHeight: pageScroller.clientHeight,
          footerBottom: footer.getBoundingClientRect().bottom,
          viewportBottom: documentFlow ? window.innerHeight : scrollport.getBoundingClientRect().bottom,
          documentBottomGap: pageScroller.scrollHeight -
            (footer.getBoundingClientRect().bottom + pageScroller.scrollTop),
          bodyScrollHeight: document.documentElement.scrollHeight,
          bodyClientHeight: document.documentElement.clientHeight,
        };
        const mobile = window.matchMedia("(max-width: 1023px)").matches;
        const footerBox = box(footer);
        const columnsBox = box(columns);
        const workspaceBox = box(workspace);
        const historyBox = history ? box(history) : null;
        const historyScroll = historyScroller ? {
          clientHeight: historyScroller.clientHeight,
          scrollHeight: historyScroller.scrollHeight,
          scrollable: historyScroller.scrollHeight > historyScroller.clientHeight + 1,
        } : null;
        const checks = {
          footerFollowsColumns: footerBox.top >= columnsBox.bottom - 1,
          footerSpansWorkspace: Math.abs(footerBox.width - workspaceBox.width) < 1,
          footerHasNaturalHeight: footerBox.height > 250,
          footerReachableByPageScroll: afterScroll.footerBottom <= afterScroll.viewportBottom + 1,
          documentEndsAtFooter: documentFlow
            ? Math.abs(afterScroll.documentBottomGap) <= 1
            : true,
          historyEndsAboveFooter: !historyBox || getComputedStyle(history!).display === "none" ||
            historyBox.bottom <= footerBox.top + 1,
          historyIsScrollableWhenPopulated: historyCount < 8 || !historyScroll || historyScroll.scrollable,
          shellUsesNaturalDocumentFlowWhenRequested: documentFlow
            ? getComputedStyle(shell).overflowY === "visible" &&
              getComputedStyle(scrollport).overflowY === "visible"
            : shell.dataset.layoutFlow === "internal",
          shellKeepsInternalScrollWhenRequested: documentFlow ||
            (shell.dataset.layoutFlow === "internal" &&
              getComputedStyle(shell).overflowY === "hidden" &&
              getComputedStyle(scrollport).overflowY === "auto"),
          noBodyExtraScroll: !documentFlow || Math.abs(afterScroll.documentBottomGap) <= 1,
          pageWasScrollableToFooter: afterScroll.scrollTop >= initialScrollTop,
        };
        window.__workspaceLayoutResult = {
          viewport: { width: window.innerWidth, height: window.innerHeight },
          theme: params.get("theme") || "light",
          contentLength,
          historyCount,
          mobile,
          shell: box(shell),
          scrollport: box(scrollport),
          workspace: workspaceBox,
          columns: columnsBox,
          footer: footerBox,
          history: historyBox,
          historyScroll,
          afterScroll,
          documentFlow,
          checks,
          passed: Object.values(checks).every(Boolean),
        };
        const output = document.getElementById("layout-result");
        if (output) output.textContent = JSON.stringify(window.__workspaceLayoutResult, null, 2);
        document.body.dataset.layoutReady = "true";
        document.body.dataset.layoutPassed = String(window.__workspaceLayoutResult.passed);
      }, 50);
    };

    const timer = window.setTimeout(measure, params.get("mobileHistory") === "1" ? 900 : 350);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <style>{`
        html[data-fixture-content="minimal"] [data-testid="home-workspace-main"] > div {
          display: none;
        }
        html[data-fixture-content="long"] [data-testid="home-workspace-main"]::after {
          content: "";
          display: block;
          height: 1100px;
        }
        html[data-layout-baseline="true"] [data-testid="home-workspace-footer"] {
          flex-shrink: 1 !important;
        }
        html[data-layout-baseline="true"] [data-testid="home-workspace-history"] {
          position: relative;
          top: auto;
          max-height: none;
        }
      `}</style>
      <AuthenticatedAppShellLayout
        header={<header className="sticky top-0 z-50 h-16 shrink-0 border-b bg-card px-5 py-4">BrightBoard · fixture header</header>}
        naturalDocumentFlow={naturalDocumentFlow}
      >
        <Home />
      </AuthenticatedAppShellLayout>
      <pre id="layout-result" aria-live="polite" hidden />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <LayoutFixture />
  </QueryClientProvider>,
);
