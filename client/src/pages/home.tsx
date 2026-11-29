import { useState, useEffect, useRef, useCallback } from "react";
import { acceptGenerationResult } from "@/lib/generation-result";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch, useLocation, Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Image, Presentation, FileText, Film, ClipboardList, Network, MailCheck, X, AlertTriangle, GraduationCap } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ContentTypeCard } from "@/components/content-type-card";
import { PromptInput } from "@/components/prompt-input";
import { GeneratedContentDisplay } from "@/components/generated-content-display";
import { GenerationProgress } from "@/components/generation-progress";
import { HistorySidebar } from "@/components/history-sidebar";
import { Footer } from "@/components/footer";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import type { ContentType, GeneratedContent, ImageOptions } from "@shared/schema";

const getContentTypes = (t: (key: string) => string) => [
  {
    type: "image" as ContentType,
    icon: Image,
    title: t("contentTypes.image"),
    description: t("contentTypes.imageDesc"),
    color: "bg-chart-4",
  },
  {
    type: "presentation" as ContentType,
    icon: Presentation,
    title: t("contentTypes.presentation"),
    description: t("contentTypes.presentationDesc"),
    color: "bg-chart-5",
  },
  {
    type: "text" as ContentType,
    icon: FileText,
    title: t("contentTypes.text"),
    description: t("contentTypes.textDesc"),
    color: "bg-chart-2",
  },
  {
    type: "storyboard" as ContentType,
    icon: Film,
    title: t("contentTypes.storyboard"),
    description: t("contentTypes.storyboardDesc"),
    color: "bg-primary",
  },
  {
    type: "worksheet" as ContentType,
    icon: ClipboardList,
    title: t("contentTypes.worksheet"),
    description: t("contentTypes.worksheetDesc"),
    color: "bg-chart-1",
  },
  {
    type: "mindmap" as ContentType,
    icon: Network,
    title: t("contentTypes.mindmap"),
    description: t("contentTypes.mindmapDesc"),
    color: "bg-chart-3",
  },
];

export default function Home() {
  const { user } = useAuth();
  return <HomeWorkspace key={user?.id ?? "signed-out"} />;
}

function HomeWorkspace() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [verifyBannerDismissed, setVerifyBannerDismissed] = useState(() =>
    localStorage.getItem("verifyBannerDismissed") === "1"
  );
  const showVerifyBanner = user && !user.emailVerified && !verifyBannerDismissed;

  const handleDismissVerifyBanner = () => {
    localStorage.setItem("verifyBannerDismissed", "1");
    setVerifyBannerDismissed(true);
  };

  const searchString = useSearch();
  const [selectedType, setSelectedType] = useState<ContentType>("image");
  const [selectedGameType, setSelectedGameType] = useState<string | null>(null);
  const [generatedContent, setGeneratedContent] = useState<string>("");
  const [generatedContentId, setGeneratedContentId] = useState<number | null>(null);
  const [generatedType, setGeneratedType] = useState<ContentType | null>(null);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<GeneratedContent | null>(null);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const selectedHistoryRef = useRef(selectedHistoryItem);
  const generatedContentIdRef = useRef(generatedContentId);
  selectedHistoryRef.current = selectedHistoryItem;
  generatedContentIdRef.current = generatedContentId;
  const [lastPrompt, setLastPrompt] = useState<{ prompt: string; gradeLevel?: string; subject?: string; slideCount?: number; videoOptions?: { length?: string; style?: string; quality?: string }; presentationOptions?: { style?: string; layout?: string; imageStyle?: string; imageQuality?: string; keyPoints?: string[]; documentContext?: string; transition?: string; transitionDelay?: number; tapToReveal?: boolean }; worksheetOptions?: { colorMode?: string; includeImages?: boolean }; referenceImage?: string; imageOptions?: ImageOptions; textOptions?: { style?: string }; activityOptions?: { gameType?: string }; includeLogo?: boolean; mindmapOptions?: { branchCount?: number; layoutStyle?: string; imageStyle?: string; imageQuality?: string; contentStyle?: string; referenceImages?: string[] } } | null>(null);
  const [quickStartPrompt, setQuickStartPrompt] = useState<string | null>(null);
  const [lowCreditType, setLowCreditType] = useState<string | null>(null);
  const [lowCreditCount, setLowCreditCount] = useState<number>(0);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const contentTypes = getContentTypes(t);

  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const type = params.get("type");
    const game = params.get("game");
    const socialLogin = params.get("social_login");

    if (socialLogin === "success") {
      // Clean the URL so the param doesn't persist or confuse the app
      window.history.replaceState({}, "", "/");
      toast({ title: "Welcome to BrightBoard", description: "You're now signed in." });
    }
    if (type && contentTypes.some(ct => ct.type === type)) {
      setSelectedType(type as ContentType);
    }
    if (game) {
      setSelectedGameType(game);
    }
  }, [searchString]);

  const [jobId, setJobId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStep, setGenerationStep] = useState("");
  const [generationPercent, setGenerationPercent] = useState(0);
  const [queuePosition, setQueuePosition] = useState(0);
  const [generationError, setGenerationError] = useState("");
  const requestEpoch = useRef(0);
  const activeJob = useRef<{ id: string; type: string; epoch: number } | null>(null);
  const pendingRequest = useRef<AbortController | null>(null);
  const generating = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; requestEpoch.current++; pendingRequest.current?.abort(); activeJob.current = null; };
  }, []);
  const referencesChanged = useCallback(() => setLastPrompt(null), []);
  useEffect(() => { setLastPrompt(null); }, [selectedType]);

  const { data: history = [] } = useQuery<GeneratedContent[]>({
    queryKey: ["/api/content", user?.id],
    queryFn: async () => (await apiRequest("GET", "/api/content")).json(),
    enabled: !!user?.id,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  });

  const { data: usageData } = useQuery<{ isPremium: boolean; remaining?: Record<string, number>; totalGenerations?: number }>({
    queryKey: ["/api/user/usage", user?.id],
    queryFn: async () => (await apiRequest("GET", "/api/user/usage")).json(),
    enabled: !!user?.id,
    staleTime: 30_000,
  });

  // Poll job status while generating
  const { data: jobStatus, error: jobError } = useQuery<any>({
    queryKey: ["/api/generate/job", user?.id, jobId],
    queryFn: async ({ signal }) => {
      if (!jobId) return null;
      const res = await fetch(`/api/generate/job/${jobId}`, { signal, cache: "no-store", credentials: "include" });
      if (!res.ok) throw new Error(res.status === 401 ? "Your session expired. Please sign in again." : res.status === 404 ? "This generation is no longer available. Check Recent creations before retrying." : "Could not check generation progress. Check your connection and Recent creations before retrying.");
      const data = await res.json().catch(() => null);
      if (!data || data.id !== jobId || !["queued", "processing", "complete", "error"].includes(data.status)) throw new Error("The generation status was invalid. Check Recent creations before retrying.");
      return data;
    },
    enabled: !!jobId,
    refetchInterval: (query) => {
      const d = query.state.data as any;
      if (d?.status === "complete" || d?.status === "error") return false;
      return 1500;
    },
    staleTime: 0,
    gcTime: 0,
    retry: 2,
  });
  useEffect(() => {
    if (!jobError || !jobId || activeJob.current?.id !== jobId) return;
    setGenerationError(jobError.message);
    setIsGenerating(false); generating.current = false;
    activeJob.current = null; setJobId(null);
  }, [jobError, jobId]);

  // Handle job status changes
  useEffect(() => {
    const job = activeJob.current;
    if (!jobStatus || !job || jobStatus.id !== job.id || job.epoch !== requestEpoch.current) return;
    setGenerationStep(jobStatus.step || "");
    setGenerationPercent(jobStatus.percent || 0);
    setQueuePosition(jobStatus.queuePosition || 0);

    if (jobStatus.status === "complete") {
      activeJob.current = null;
      generating.current = false;
      setIsGenerating(false);
      setJobId(null);
      if (jobStatus.limitReached || (jobStatus.error && !jobStatus.result)) {
        toast({
          title: t("home.generationFailed"),
          description: jobStatus.error || t("home.tryAgain"),
          variant: "destructive",
        });
      } else if (jobStatus.result) {
        try { acceptGenerationResult(jobStatus.result, user!.id, job.type); }
        catch (error) { setGenerationError((error as Error).message); return; }
        setGeneratedContent(jobStatus.result.content);
        setGeneratedType(jobStatus.result.type);
        setGeneratedContentId(typeof jobStatus.result.id === "number" ? jobStatus.result.id : null);
        setSelectedHistoryItem(null);
        queryClient.invalidateQueries({ queryKey: ["/api/content"] });
        toast({ title: t("home.contentCreated"), description: t("home.contentReady") });
        // Refresh usage counts so content-type card badges update
        queryClient.invalidateQueries({ queryKey: ["/api/user/usage"] });
        // Check remaining credits after generation
        (async () => {
          try {
            const usageRes = await fetch("/api/user/usage");
            if (usageRes.ok) {
              const freshUsage = await usageRes.json();
              if (!alive.current || requestEpoch.current !== job.epoch) return;
              if (!freshUsage.isPremium && freshUsage.remaining) {
                const rem = freshUsage.remaining[jobStatus.result.type] ?? 0;
                if (rem <= 1) {
                  setLowCreditType(jobStatus.result.type);
                  setLowCreditCount(rem);
                }
              }
            }
          } catch {}
        })();
      } else {
        setGenerationError("Generation ended without a saved result. Check Recent creations before retrying. No previous document was substituted.");
      }
    }
    if (jobStatus.status === "error") {
      activeJob.current = null; generating.current = false;
      setGenerationError(jobStatus.error || "Generation could not complete.");
      setIsGenerating(false);
      setJobId(null);
      toast({
        title: t("home.generationFailed"),
        description: jobStatus.error || t("home.tryAgain"),
        variant: "destructive",
      });
    }
  }, [jobStatus]);

  const handleDelete = async (id: number) => {
    await apiRequest("DELETE", `/api/content/${id}`);
    queryClient.invalidateQueries({ queryKey: ["/api/content"] });
    toast({ title: t("home.deleted"), description: t("home.contentRemoved") });
  };

  const startGeneration = async (payload: Record<string, any>) => {
    if (!user?.id || generating.current) return;
    const epoch = ++requestEpoch.current;
    const controller = new AbortController();
    pendingRequest.current?.abort(); pendingRequest.current = controller;
    generating.current = true;
    activeJob.current = null; setJobId(null);
    setGeneratedContent(""); setGeneratedContentId(null); setSelectedHistoryItem(null);
    setGenerationError("");
    setIsGenerating(true);
    setGenerationStep("Starting up...");
    setGenerationPercent(0);
    setQueuePosition(0);
    try {
      const res = await fetch("/api/generate", {
        method: "POST", credentials: "include", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const failure = await res.json().catch(() => null);
        throw new Error(res.status === 401 ? "Please sign in again to generate." : failure?.error || "Generation could not start. Please retry.");
      }
      const { jobId: newJobId, error } = await res.json();
      if (!alive.current || epoch !== requestEpoch.current) return;
      if (error) throw new Error(error);
      if (typeof newJobId !== "string" || !newJobId) throw new Error("The server did not return a generation reference.");
      activeJob.current = { id: newJobId, type: payload.type, epoch };
      setJobId(newJobId);
    } catch (err: any) {
      if (!alive.current || epoch !== requestEpoch.current || controller.signal.aborted) return;
      generating.current = false;
      setGenerationError(err.message || "Generation could not start.");
      setIsGenerating(false);
      toast({ title: t("home.generationFailed"), description: err.message || t("home.tryAgain"), variant: "destructive" });
    }
  };

  const handleGenerate = (prompt: string, gradeLevel?: string, subject?: string, slideCount?: number, videoOptions?: { length?: string; style?: string; quality?: string }, presentationOptions?: { style?: string; layout?: string; imageStyle?: string; imageQuality?: string; keyPoints?: string[]; documentContext?: string; transition?: string; transitionDelay?: number; tapToReveal?: boolean }, referenceImage?: string, worksheetOptions?: { colorMode?: string; includeImages?: boolean }, imageOptions?: ImageOptions, textOptions?: { style?: string }, activityOptions?: { gameType?: string }, includeLogo?: boolean, mindmapOptions?: { branchCount?: number; layoutStyle?: string; imageStyle?: string; imageQuality?: string; contentStyle?: string; referenceImages?: string[] }, referencePurpose?: "content" | "style" | "edit" | "exact-logo") => {
    const payload = { type: selectedType, prompt, gradeLevel, subject, slideCount, videoOptions, presentationOptions, worksheetOptions, referenceImage, imageOptions, textOptions, activityOptions, includeLogo, mindmapOptions, referencePurpose };
    setLastPrompt({ prompt, gradeLevel, subject, slideCount, videoOptions, presentationOptions, worksheetOptions, referenceImage, imageOptions, textOptions, activityOptions, includeLogo, mindmapOptions, ...{ referencePurpose, type: selectedType } });
    startGeneration(payload);
  };

  const handleRegenerate = () => {
    if (lastPrompt) startGeneration({ type: selectedType, ...lastPrompt });
  };

  const handleSelectHistory = (item: GeneratedContent) => {
    if (generating.current || item.userId !== user?.id) return;
    setLastPrompt(null); setGenerationError("");
    setSelectedHistoryItem(item);
    setGeneratedContent(item.content);
    setGeneratedContentId(null);
    setSelectedType(item.type as ContentType);
  };

  const handlePromptSelect = (prompt: string, type: ContentType) => {
    setSelectedType(type);
    setQuickStartPrompt(prompt);
    setTimeout(() => setQuickStartPrompt(null), 200);
  };

  const displayContent = selectedHistoryItem?.content || generatedContent;
  const referenceWarnings = (() => {
    try { const value = JSON.parse(displayContent || "{}").referenceWarnings; return Array.isArray(value) ? value.filter(v => typeof v === "string") : []; }
    catch { return []; }
  })();
  const displayedContentId = selectedHistoryItem?.id ?? generatedContentId;

  const handleLogoSaved = (record: GeneratedContent) => {
    queryClient.setQueriesData<GeneratedContent[]>({ queryKey: ["/api/content"] }, (old) =>
      old?.map((item) => item.id === record.id ? record : item)
    );
    if (selectedHistoryRef.current?.id === record.id) {
      setSelectedHistoryItem(record);
      setGeneratedContent(record.content);
    } else if (!selectedHistoryRef.current && generatedContentIdRef.current === record.id) {
      setGeneratedContent(record.content);
    }
  };

  // Use server-provided lifetime generation count for reliable first-time detection
  const isFirstTimeUser = usageData
    ? (usageData.totalGenerations === 0)
    : (history.length === 0 && !generatedContent);

  const LOW_CREDIT_LABELS: Record<string, string> = {
    image: "educational images",
    presentation: "lesson slides",
    mindmap: "mind maps",
    worksheet: "worksheets",
    text: "text content",
    activity: "activities",
    storyboard: "video storyboards",
  };

  return (
    <div className="flex min-h-full flex-col bg-background page-shell" data-testid="home-workspace">
      <div className="flex flex-1 items-stretch" data-testid="home-workspace-columns">
      {/* Main Content */}
      <div className="flex-1 min-w-0" data-testid="home-workspace-main">
        <div className="max-w-5xl mx-auto px-4 md:px-8 py-7 md:py-10 space-y-8">
          <div className="lg:hidden">
            <Button variant="outline" onClick={() => setMobileHistoryOpen(true)} data-testid="button-mobile-history">Recent creations ({history.length})</Button>
            <Sheet open={mobileHistoryOpen} onOpenChange={setMobileHistoryOpen}>
              <SheetContent side="right" className="flex flex-col p-0">
                <SheetHeader className="p-5"><SheetTitle>Recent creations</SheetTitle></SheetHeader>
                <div className="min-h-0 flex-1 overflow-y-auto" data-testid="mobile-history">
                  <HistorySidebar history={history} onSelect={item => { handleSelectHistory(item); setMobileHistoryOpen(false); }} onDelete={handleDelete} selectedId={selectedHistoryItem?.id} />
                </div>
              </SheetContent>
            </Sheet>
          </div>

          {/* Email verification banner */}
          {showVerifyBanner && (
            <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 px-4 py-3 text-sm" data-testid="banner-verify-email">
              <MailCheck className="h-4 w-4 text-amber-600 shrink-0" />
              <p className="flex-1 text-amber-800 dark:text-amber-300">
                <strong>Almost done!</strong> Please verify your email address.{" "}
                <button
                  className="underline font-medium hover:no-underline"
                  onClick={() => setLocation(`/verify-email?email=${encodeURIComponent(user?.email || "")}`)}
                  data-testid="link-go-verify"
                >
                  Click here to verify
                </button>
              </p>
              <button onClick={handleDismissVerifyBanner} className="text-amber-600 hover:text-amber-800 dark:text-amber-400" data-testid="button-dismiss-verify-banner">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div className="space-y-2">
            <p className="bb-eyebrow">BrightBoard · Teacher workspace</p>
            <h1 className="bb-display text-3xl md:text-4xl font-extrabold tracking-tight">
              {t("home.whatCreate")}
            </h1>
            <p className="text-muted-foreground">
              {t("home.chooseType")}
            </p>
            </div>
          </div>

          {/* Content Type Selection - Horizontal scroll on mobile */}
          <div className="overflow-x-auto -mx-4 px-4 md:-mx-6 md:px-6 pb-2">
            <div className="flex gap-3 min-w-max sm:grid sm:grid-cols-3 lg:grid-cols-5 sm:min-w-0">
              {contentTypes.map((ct) => (
                <ContentTypeCard
                  key={ct.type}
                  icon={ct.icon}
                  title={ct.title}
                  description={ct.description}
                  color={ct.color}
                  isSelected={selectedType === ct.type}
                  onClick={() => {
                    if (generating.current) return;
                    setSelectedType(ct.type);
                    setSelectedHistoryItem(null);
                    setGeneratedContentId(null);
                    setGeneratedContent(""); setGeneratedType(null); setLastPrompt(null); setGenerationError("");
                  }}
                  testId={`card-type-${ct.type}`}
                  remaining={usageData && !usageData.isPremium && usageData.remaining
                    ? usageData.remaining[ct.type]
                    : undefined}
                />
              ))}
              <Link href="/studio" data-testid="card-type-studio" className="block w-[140px] sm:w-auto flex-shrink-0 sm:flex-shrink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
                <Card className="h-full p-3 hover-elevate transition-all duration-200 hover:border-primary/50">
                  <div className="flex flex-col items-center text-center gap-2 sm:flex-row sm:items-start sm:text-left sm:gap-3">
                    <div className="p-2 rounded-lg bg-primary text-primary-foreground"><GraduationCap className="h-4 w-4 sm:h-5 sm:w-5" /></div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-xs sm:text-sm">{t("contentTypes.studio")}</h3>
                      <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5">{t("contentTypes.studioDesc")}</p>
                    </div>
                  </div>
                </Card>
              </Link>
              <a href="/tv/" aria-label="Open BrightboardTV"><Card data-testid="card-type-tv" className="w-[140px] sm:w-auto flex-shrink-0 sm:flex-shrink p-3 cursor-pointer hover:border-primary">
                <div className="flex flex-col items-center text-center gap-2 sm:flex-row sm:items-start sm:text-left sm:gap-3">
                  <div className="p-2 rounded-lg bg-cyan-700" aria-hidden="true">
                    <svg viewBox="0 0 24 24" className="h-4 w-4 sm:h-5 sm:w-5 text-white" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m7 2 5 3 5-3" />
                      <rect x="2" y="5" width="20" height="15" rx="2" />
                      <path d="M9 23h6" />
                      <text x="12" y="16" textAnchor="middle" fill="currentColor" stroke="none" fontSize="10" fontWeight="800">B</text>
                    </svg>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-xs sm:text-sm">{t("contentTypes.tv")}</h3>
                    <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5">Present, draw, explore 3D and control your screen remotely.</p>
                  </div>
                </div>
              </Card></a>
              <Link href="/editor" aria-label="Open free BrightBoard Editor"><Card data-testid="card-type-media-studio" className="w-[140px] sm:w-auto flex-shrink-0 sm:flex-shrink p-3 cursor-pointer hover:border-primary">
                <div className="flex flex-col items-center text-center gap-2 sm:flex-row sm:items-start sm:text-left sm:gap-3">
                  <div className="p-2 rounded-lg bg-teal-800 text-white font-bold" aria-hidden="true">M</div>
                  <div className="flex-1 min-w-0"><h3 className="font-semibold text-xs sm:text-sm">BrightBoard Editor</h3><p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5">Free local image, video & audio creation. Open source.</p></div>
                </div>
              </Card></Link>
            </div>
          </div>

          {/* Low-credit amber banner */}
          {lowCreditType && (
            <div
              data-testid="low-credit-banner"
              className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 px-4 py-3 text-sm"
            >
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {lowCreditCount > 0
                    ? `You have ${lowCreditCount} ${LOW_CREDIT_LABELS[lowCreditType] || "content"} left today — make it count!`
                    : `You've used all your free ${LOW_CREDIT_LABELS[lowCreditType] || "content"} for today.`
                  }{" "}
                  Upgrade to keep creating without limits.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href="/pricing"
                  data-testid="low-credit-upgrade-btn"
                  className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 transition-colors"
                >
                  Upgrade
                </a>
                <button
                  onClick={() => setLowCreditType(null)}
                  data-testid="low-credit-dismiss-btn"
                  className="text-amber-600 dark:text-amber-400 hover:text-amber-800 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Prompt Input */}
          <PromptInput
            selectedType={selectedType}
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
            defaultGameType={selectedGameType}
            externalPrompt={quickStartPrompt}
            onReferencesChange={referencesChanged}
          />

          {/* Live Generation Progress */}
          {isGenerating && (
            <GenerationProgress
              step={generationStep}
              percent={generationPercent}
              queuePosition={queuePosition}
              contentType={selectedType}
            />
          )}

          {/* Generated Content */}
          {!isGenerating && referenceWarnings.length > 0 && <div role="status" className="rounded-lg border border-amber-400 p-4 text-sm"><strong>Reference notes</strong>{referenceWarnings.map((warning, i) => <p key={i}>{warning}</p>)}</div>}
          {generationError && <div role="alert" className="rounded-lg border border-destructive p-4 text-sm text-destructive">{generationError}</div>}
          {!isGenerating && (
            <GeneratedContentDisplay
              type={selectedHistoryItem?.type as ContentType || generatedType || selectedType}
              content={displayContent}
              isLoading={false}
              onRegenerate={lastPrompt ? handleRegenerate : undefined}
              isFirstTimeUser={isFirstTimeUser}
              onPromptSelect={handlePromptSelect}
              contentId={displayedContentId}
              onLogoSaved={handleLogoSaved}
            />
          )}
        </div>
      </div>

      {/* History Sidebar */}
      <div className="relative w-72 shrink-0 border-l bg-card/50 hidden lg:block overflow-hidden" data-testid="home-workspace-history">
        <div className="absolute inset-0 flex flex-col" data-testid="home-workspace-history-panel">
          <div className="p-4 border-b shrink-0">
            <h2 className="font-semibold text-sm">{t("home.recentCreations")}</h2>
            <p className="text-xs text-muted-foreground mt-1">Recent creations are saved for 24 hours. Download or export to BrightboardTV to keep a copy.</p>
          </div>
          <div className="flex-1 min-h-0">
            <HistorySidebar
              history={history}
              onSelect={handleSelectHistory}
              onDelete={handleDelete}
              selectedId={selectedHistoryItem?.id}
            />
          </div>
        </div>
      </div>
      </div>
      <div data-testid="home-workspace-footer">
        <Footer />
      </div>
    </div>
  );
}
