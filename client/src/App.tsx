import { Switch, Route, Link, useLocation } from "wouter";
import BrightboardTVPage from "@/pages/brightboardtv";
import MediaStudioPage from "@/pages/media-studio";
import EditorIntroduction from "@/pages/editor-introduction";
import { pendingAuthReturn, clearAuthReturn } from "@/lib/editor-entry";
import SharedDocumentPage from "@/pages/shared-document";
import SharedDocumentsPage from "@/pages/shared-documents";
import { SharedAuthGate, SharingBridge } from "@/components/sharing-bridge";
import { SharingInboxLink } from "@/components/sharing-inbox-link";
import DevelopersPage from "@/pages/developers";
import { useEffect } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageSelector } from "@/components/language-selector";
import { LogoSettings } from "@/components/logo-settings";
import AccountSettings from "@/pages/account-settings";
import { GamesLauncher } from "@/components/games-launcher";
import { Sparkles, GraduationCap, LogOut, Crown, User, BarChart3, Receipt, Files } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/use-auth";
import { useLibraryAccess } from "@/hooks/use-library-access";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import LandingPage from "@/pages/landing";
import PricingPage from "@/pages/pricing";
import CheckoutPage from "@/pages/checkout";
import Terms from "@/pages/terms";
import Privacy from "@/pages/privacy";
import Refund from "@/pages/refund";
import Affiliate from "@/pages/affiliate";
import About from "@/pages/about";
import Contact from "@/pages/contact";
import LoginPage from "@/pages/login";
import SignupPage from "@/pages/signup";
import VerifyEmailPage from "@/pages/verify-email";
import FileToolsPage from "@/pages/file-tools";
import StudioPage from "@/pages/studio";
import GamesPage from "@/pages/games";
import OwnerDashboard from "@/pages/owner-dashboard";
import OwnerExpenses from "@/pages/owner-expenses";
import PaymentCallbackPage from "@/pages/payment-callback";
import BillingPage from "@/pages/billing";
import Blog from "@/pages/blog";
import BlogPost from "@/pages/blog-post";
import HowItWorks from "@/pages/how-it-works";
import Features from "@/pages/features";
import AdsLanding from "@/pages/ads-landing";
import Resources from "@/pages/resources";
import TeachingTips from "@/pages/teaching-tips";
import FlashcardsPage from "@/pages/flashcards";
import LibraryManagePage from "@/pages/library-manage";
import CareersPage from "@/pages/careers";
import { useOrganizationSettings } from "@/hooks/use-organization-settings";
import { AuthenticatedAppShellLayout } from "@/components/authenticated-app-shell-layout";

function PageTracker() {
  const [location] = useLocation();
  useEffect(() => {
    fetch("/api/track/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: location }),
    }).catch(() => {});
  }, [location]);
  return null;
}

function Router() {
  const { user, isLoading, isAuthenticated } = useAuth();
  const [location, setLocation] = useLocation();
  useEffect(() => {
    if (isLoading || !isAuthenticated) return;
    const destination = pendingAuthReturn();
    if (!destination) return;
    if (location + window.location.search === destination) clearAuthReturn();
    else if (["/", "/login", "/signup", "/verify-email"].includes(location)) {
      setLocation(destination, { replace: true });
    }
  }, [isLoading, isAuthenticated, location, setLocation]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full bg-background">
        <div className="h-10 w-10 rounded-xl border border-primary/20 bg-primary/10 grid place-items-center">
          <GraduationCap className="h-5 w-5 text-primary animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <Switch>
      {/* Ad landing page - always public */}
      <Route path="/ads" component={AdsLanding} />

      {/* Public pages - accessible without auth */}
      <Route path="/terms" component={Terms} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/refund" component={Refund} />
      <Route path="/affiliate" component={Affiliate} />
      <Route path="/about" component={About} />
      <Route path="/brightboardtv" component={BrightboardTVPage} />
      <Route path="/editor" component={EditorIntroduction} />
      <Route path="/editor/workspace" component={MediaStudioPage} />
        <Route path="/media-studio" component={MediaStudioPage} />
      <Route path="/developers" component={DevelopersPage} />
      <Route path="/shared">{() => <SharedAuthGate><SharedDocumentsPage /></SharedAuthGate>}</Route>
      <Route path="/share/:id" component={SharedDocumentPage} />
      <Route path="/contact" component={Contact} />
      <Route path="/pricing" component={PricingPage} />
      <Route path="/checkout" component={CheckoutPage} />
      <Route path="/payment/callback" component={PaymentCallbackPage} />
      <Route path="/billing" component={BillingPage} />
      <Route path="/account/settings" component={AccountSettings} />
      <Route path="/login" component={LoginPage} />
      <Route path="/signup" component={SignupPage} />
      <Route path="/verify-email" component={VerifyEmailPage} />
      <Route path="/file-tools" component={FileToolsPage} />
      <Route path="/studio" component={StudioPage} />
      <Route path="/games" component={GamesPage} />
      <Route path="/blog" component={Blog} />
      <Route path="/blog/:slug" component={BlogPost} />
      <Route path="/how-it-works" component={HowItWorks} />
      <Route path="/features" component={Features} />
      <Route path="/resources" component={Resources} />
      <Route path="/teaching-tips" component={TeachingTips} />
      <Route path="/flashcards" component={FlashcardsPage} />
      <Route path="/library/manage" component={LibraryManagePage} />
      <Route path="/careers" component={CareersPage} />
      
      {/* Owner pages - owner only */}
      <Route path="/owner-dashboard" component={OwnerDashboard} />
      <Route path="/owner-expenses" component={OwnerExpenses} />
      
      {/* Protected pages - require auth */}
      {!isAuthenticated ? (
        <Route component={LandingPage} />
      ) : (
        <>
          <Route path="/" component={Home} />
          <Route component={NotFound} />
        </>
      )}
    </Switch>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const { canManage } = useLibraryAccess();
  const { data: subscriptionStatus } = useQuery({
    queryKey: ["/api/subscription/status"],
    enabled: isAuthenticated,
  });
  
  if (isLoading) {
    return <div className="w-8 h-8 rounded-full bg-muted animate-pulse" />;
  }

  if (!isAuthenticated || !user) {
    return (
      <Button asChild size="sm" data-testid="button-login-header">
        <Link href="/login">{t("common.signIn")}</Link>
      </Button>
    );
  }

  const isPremium = (subscriptionStatus as any)?.isPremium;
  const initials = `${user.firstName?.[0] || ""}${user.lastName?.[0] || ""}`.toUpperCase() || "U";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-9 w-9 rounded-full" data-testid="button-user-menu">
          <Avatar className="h-9 w-9">
            <AvatarImage src={user.profileImageUrl || undefined} alt={user.firstName || "User"} />
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          {isPremium && (
            <span className="absolute -top-1 -right-1 bg-amber-500 rounded-full p-0.5">
              <Crown className="w-3 h-3 text-white" />
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <div className="flex items-center justify-start gap-2 p-2">
          <Avatar className="h-8 w-8">
            <AvatarImage src={user.profileImageUrl || undefined} alt={user.firstName || "User"} />
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <div className="flex flex-col space-y-0.5">
            <p className="text-sm font-medium">{user.firstName} {user.lastName}</p>
            <p className="text-xs text-muted-foreground">{user.email}</p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="cursor-pointer" asChild>
          <Link href="/account/settings" className="flex items-center gap-2" data-testid="link-account-settings">
            <User className="w-4 h-4" />
            <span>Account settings</span>
          </Link>
        </DropdownMenuItem>
        {canManage && <DropdownMenuItem className="cursor-pointer" asChild>
          <Link href="/library/manage" className="flex items-center gap-2" data-testid="link-library-manage">
            <Files className="w-4 h-4" />
            <span>Flashcard library</span>
          </Link>
        </DropdownMenuItem>}
        {user.isOwner && (
          <DropdownMenuItem className="cursor-pointer" asChild>
            <a href="/owner-dashboard" className="flex items-center gap-2" data-testid="link-owner-dashboard">
              <BarChart3 className="w-4 h-4" />
              <span>{t("common.ownerDashboard")}</span>
              <Badge className="ml-auto text-xs bg-yellow-500">{t("common.owner")}</Badge>
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="cursor-pointer" asChild>
          <a href="/pricing" className="flex items-center gap-2">
            <Crown className="w-4 h-4" />
            <span>{isPremium ? t("common.manageSubscription") : t("common.upgrade")}</span>
            {!isPremium && (
              <Badge variant="secondary" className="ml-auto text-xs">PRO</Badge>
            )}
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" asChild>
          <a href="/billing" className="flex items-center gap-2" data-testid="link-billing">
            <Receipt className="w-4 h-4" />
            <span>Billing & Usage</span>
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem 
          className="cursor-pointer flex items-center gap-2 text-destructive" 
          onClick={() => logout()}
          data-testid="button-logout"
        >
          <LogOut className="w-4 h-4" />
          <span>{t("common.signOut")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HeaderWithLogo() {
  const { t } = useTranslation();
  const { isAuthenticated, isLoading } = useAuth();
  const { data: settings } = useOrganizationSettings();

  if (isLoading || !isAuthenticated) {
    return null;
  }

  return (
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 md:px-7 py-2.5 border-b border-border/80 bg-card/90 backdrop-blur-xl sticky top-0 z-50 shadow-xs">
      <div className="flex items-center gap-3">
        <img 
          src="/logo.png" 
          alt=""
          className="h-10 w-10 rounded-xl object-contain bg-white p-1 ring-1 ring-border/70"
          data-testid="img-brightboard-logo"
        />
        <div>
          <h1 className="font-bold text-lg tracking-tight flex items-center gap-2 text-foreground">
            BrightBoard
            <GraduationCap className="h-4 w-4 text-muted-foreground" />
          </h1>
          <p className="text-xs text-muted-foreground -mt-0.5">{t("common.tagline")}</p>
        </div>
      </div>
      <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5 sm:gap-2">
        {settings?.logo && (
          <img
            src={settings.logo}
            alt="Organization logo"
            className="h-8 w-8 object-contain rounded"
            data-testid="img-header-logo"
          />
        )}
        <Button asChild size="sm" variant="outline" className="gap-2" data-testid="button-files-converter">
          <Link href="/file-tools"><Files className="h-4 w-4" /><span>Files Converter</span></Link>
        </Button>
        <GamesLauncher />
        <LogoSettings />
        <SharingInboxLink />
        <LanguageSelector />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}

function PublicHeader() {
  const { t } = useTranslation();
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-xl">
      <div className="bb-page flex min-h-16 items-center justify-between gap-4 py-2">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="BrightBoard home">
          <img src="/logo.png" alt="" className="h-9 w-9 rounded-xl object-contain bg-white p-0.5 ring-1 ring-border/70" />
          <span className="font-bold tracking-tight text-foreground">BrightBoard</span>
        </Link>
        <nav className="hidden items-center gap-5 lg:flex" aria-label="Main navigation">
          <Link href="/features" className="text-sm text-muted-foreground hover:text-primary transition-colors">{t("common.features")}</Link>
          <Link href="/how-it-works" className="hidden xl:block text-sm text-muted-foreground hover:text-primary transition-colors">{t("footer.howItWorks")}</Link>
          <Link href="/studio" className="text-sm font-semibold text-primary hover:text-accent transition-colors">Teacher Studio</Link>
          <Link href="/resources" className="text-sm text-muted-foreground hover:text-primary transition-colors">{t("footer.resources", { defaultValue: "Resources" })}</Link>
          <Link href="/about" className="text-sm text-muted-foreground hover:text-primary transition-colors">{t("footer.about")}</Link>
          <Link href="/pricing" className="text-sm text-muted-foreground hover:text-primary transition-colors">{t("common.pricing")}</Link>
        </nav>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <LanguageSelector />
          <ThemeToggle />
          <Button asChild size="sm" className="rounded-full px-4" data-testid="button-login-header">
            <Link href="/login">{t("common.signIn")}</Link>
          </Button>
        </div>
      </div>
      <nav className="no-scrollbar flex gap-5 overflow-x-auto border-t border-border/60 px-4 py-2.5 lg:hidden" aria-label="Mobile navigation">
        <Link href="/features" className="shrink-0 text-xs font-medium text-muted-foreground">{t("common.features")}</Link>
        <Link href="/studio" className="shrink-0 text-xs font-semibold text-primary">Teacher Studio</Link>
        <Link href="/resources" className="shrink-0 text-xs font-medium text-muted-foreground">{t("footer.resources", { defaultValue: "Resources" })}</Link>
        <Link href="/about" className="shrink-0 text-xs font-medium text-muted-foreground">{t("footer.about")}</Link>
        <Link href="/pricing" className="shrink-0 text-xs font-medium text-muted-foreground">{t("common.pricing")}</Link>
      </nav>
    </header>
  );
}

function AppShell() {
  const { isAuthenticated, isLoading } = useAuth();
  const [location] = useLocation();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (isAuthenticated) {
    return (
      <AuthenticatedAppShellLayout
        header={<HeaderWithLogo />}
        naturalDocumentFlow={location === "/"}
      >
        <PageTracker />
        <Router />
      </AuthenticatedAppShellLayout>
    );
  }

  const standaloneRoutes = ["/", "/login", "/signup", "/verify-email", "/ads", "/payment/callback", "/checkout", "/file-tools", "/editor/workspace", "/media-studio"];
  const hasPublicHeader = !standaloneRoutes.includes(location);
  return (
    <div className="min-h-screen w-full bg-background">
      <PageTracker />
      {hasPublicHeader && <PublicHeader />}
      <Router />
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AppShell />
          <SharingBridge />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
