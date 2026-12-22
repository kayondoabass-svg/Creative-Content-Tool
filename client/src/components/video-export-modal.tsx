import { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Loader2,
  Film,
  Volume2,
  Music,
  Download,
  Crown,
  Subtitles,
  Lock,
  Sparkles,
  Share2,
  CheckCircle2,
  RotateCcw,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useSubscription } from "@/hooks/use-subscription";
import { Link } from "wouter";
import type { StoryboardFrame } from "@shared/schema";

interface VideoExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  content: string;
  contentId?: number | null;
  storyboardData: {
    title: string;
    description?: string;
    frames: StoryboardFrame[];
  } | null;
}

interface ExportJobStatus {
  jobId: string;
  mode: "ai-clip" | "slideshow";
  status: "queued" | "running" | "completed" | "failed";
  stage: string;
  percent: number;
  filename: string;
  mimeType: string;
  fileSize?: number;
  error?: string;
  downloadUrl?: string;
  previewUrl?: string;
}

const voiceOptions = [
  { value: "nova", label: "Nova (Female, Warm)" },
  { value: "alloy", label: "Alloy (Neutral)" },
  { value: "echo", label: "Echo (Male)" },
  { value: "fable", label: "Fable (British)" },
  { value: "onyx", label: "Onyx (Male, Deep)" },
  { value: "shimmer", label: "Shimmer (Female, Expressive)" },
];

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function VideoExportModal({ isOpen, onClose, content, contentId, storyboardData }: VideoExportModalProps) {
  const [exportMode, setExportMode] = useState<"ai-clip" | "slideshow">("ai-clip");
  const [clipDuration, setClipDuration] = useState<"5" | "8" | "12" | "30" | "60">("8");
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16">("16:9");
  const [includeNarration, setIncludeNarration] = useState(true);
  const [includeMusic, setIncludeMusic] = useState(true);
  const [includeSubtitles, setIncludeSubtitles] = useState(false);
  const [voice, setVoice] = useState("nova");
  const [isExporting, setIsExporting] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [jobProgress, setJobProgress] = useState<{ stage: string; percent: number } | null>(null);
  const [readyJob, setReadyJob] = useState<ExportJobStatus | null>(null);
  const pollAbortRef = useRef<boolean>(false);
  const { toast } = useToast();
  const { isPremium } = useSubscription();

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    if (!isOpen) {
      pollAbortRef.current = true;
      setIsExporting(false);
      setJobProgress(null);
    } else {
      pollAbortRef.current = false;
    }
    return () => {
      pollAbortRef.current = true;
    };
  }, [isOpen]);

  const pollExportJob = async (jobId: string): Promise<ExportJobStatus> => {
    const startedAt = Date.now();
    const maxWaitMs = 10 * 60 * 1000; // Up to 10 minutes for 60s multi-segment AI video

    while (!pollAbortRef.current) {
      if (Date.now() - startedAt > maxWaitMs) {
        throw new Error("Video export took too long. Please try a shorter duration or try again.");
      }
      await new Promise((r) => setTimeout(r, 2000));
      if (pollAbortRef.current) {
        throw new Error("Export cancelled");
      }

      const pollResp = await fetch(`/api/video/exports/${encodeURIComponent(jobId)}`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      if (!pollResp.ok) {
        const errData = await pollResp.json().catch(() => ({}));
        throw new Error(errData.error || "Could not check video export status.");
      }

      const job = (await pollResp.json()) as ExportJobStatus;
      setJobProgress({ stage: job.stage, percent: job.percent });

      if (job.status === "completed") {
        return job;
      }
      if (job.status === "failed") {
        throw new Error(job.error || "Video export failed. Please try again.");
      }
    }
    throw new Error("Export cancelled");
  };

  const handleExport = async () => {
    try {
      pollAbortRef.current = false;
      setReadyJob(null);
      setIsExporting(true);
      setJobProgress({
        stage: exportMode === "ai-clip" ? "Starting AI Motion Video..." : "Starting Slideshow MP4...",
        percent: 5,
      });

      if (exportMode === "ai-clip" && !isPremium) {
        throw new Error("AI Motion Video is a Premium feature. Switch to Slideshow MP4 or upgrade to Premium.");
      }

      const parsedStoryboard = (() => {
        try { return JSON.parse(content); } catch { return storyboardData || {}; }
      })();

      const payload =
        exportMode === "ai-clip"
          ? {
              mode: "ai-clip" as const,
              title: storyboardData?.title || parsedStoryboard?.title || "Educational Lesson",
              prompt: storyboardData?.description || parsedStoryboard?.description || "",
              scenes: (storyboardData?.frames || parsedStoryboard?.frames || []).slice(0, 12).map((f: any) => ({
                description: f?.description,
                dialogue: f?.dialogue,
                action: f?.action,
              })),
              durationSeconds: Number(clipDuration) as 5 | 8 | 12 | 30 | 60,
              aspectRatio,
              style: parsedStoryboard?.style === "Real Life" ? "real-life" : "animation",
              language: parsedStoryboard?.language || "English",
              includeNarration,
              includeMusic,
              includeSubtitles,
              voice,
            }
          : {
              mode: "slideshow" as const,
              // Send only contentId when saved so phones don't upload 10+ MB of base64 images over mobile data
              ...(contentId ? { contentId } : { content }),
              includeNarration: isPremium ? includeNarration : false,
              includeMusic: isPremium ? includeMusic : false,
              includeSubtitles: isPremium ? includeSubtitles : false,
              voice,
            };

      const startResp = await fetch("/api/video/exports/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (!startResp.ok) {
        const errorData = await startResp.json().catch(() => ({}));
        throw new Error(errorData.error || "Could not start video export.");
      }

      const startedJob = (await startResp.json()) as ExportJobStatus;
      setJobProgress({ stage: startedJob.stage, percent: startedJob.percent });

      const completed = await pollExportJob(startedJob.jobId);
      setReadyJob(completed);
      setJobProgress(null);

      toast({
        title: "Your MP4 video is ready!",
        description: "Preview it below, then tap Download MP4 or Save / Share to save it to your device.",
      });
    } catch (error: any) {
      if (error?.message === "Export cancelled") return;
      toast({
        title: "Export failed",
        description: error?.message || "Please try again later.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleNativeShare = async () => {
    if (!readyJob?.downloadUrl) return;
    try {
      setIsSharing(true);
      const resp = await fetch(readyJob.downloadUrl, { credentials: "include" });
      if (!resp.ok) throw new Error("Could not load video file for sharing.");
      const blob = await resp.blob();
      const file = new File([blob], readyJob.filename || "brightboard-video.mp4", {
        type: readyJob.mimeType || "video/mp4",
      });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: storyboardData?.title || "BrightBoard Video",
        });
      } else {
        // Fallback to direct download URL if browser doesn't support file sharing
        window.location.assign(readyJob.downloadUrl);
      }
    } catch (error: any) {
      if (error?.name === "AbortError") return; // User dismissed native share sheet
      toast({
        title: "Could not open share sheet",
        description: "Use the Download MP4 button to save your video directly.",
        variant: "destructive",
      });
    } finally {
      setIsSharing(false);
    }
  };

  const framesWithImages = storyboardData?.frames.filter((f) => f.image) || [];
  const estimatedDuration = framesWithImages.length * 4;

  const getImageSrc = (image: string) => {
    if (image.startsWith("data:") || image.startsWith("http")) {
      return image;
    }
    return `data:image/png;base64,${image}`;
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        overlayClassName="z-[2147483646]"
        className="z-[2147483647] w-[calc(100vw-1.5rem)] max-w-md max-h-[90dvh] overflow-y-auto p-5 sm:p-6"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <Film className="h-5 w-5 text-primary shrink-0" />
            <span>Export Video</span>
            {isPremium && (
              <Badge variant="secondary" className="ml-auto shrink-0">
                <Crown className="h-3 w-3 mr-1" />
                Premium
              </Badge>
            )}
          </DialogTitle>
        </DialogHeader>

        {readyJob ? (
          <div className="space-y-4 py-2" data-testid="video-ready-panel">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                MP4 ready{readyJob.fileSize ? ` · ${formatFileSize(readyJob.fileSize)}` : ""}
              </span>
            </div>

            {readyJob.previewUrl && (
              <div className="rounded-lg overflow-hidden bg-black border">
                <video
                  controls
                  playsInline
                  preload="metadata"
                  src={readyJob.previewUrl}
                  className="w-full max-h-56 object-contain"
                  data-testid="video-export-preview"
                />
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Tap <strong>Download MP4</strong> to save directly, or use <strong>Save / Share</strong> on phone &amp; tablet to save to Photos or Files.
            </p>

            <div className="flex flex-col gap-2">
              <Button asChild className="w-full" data-testid="button-download-ready-mp4">
                <a href={readyJob.downloadUrl} download={readyJob.filename}>
                  <Download className="h-4 w-4 mr-2" />
                  Download MP4
                </a>
              </Button>

              {canNativeShare && (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={handleNativeShare}
                  disabled={isSharing}
                  data-testid="button-share-ready-mp4"
                >
                  {isSharing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Preparing Save / Share...
                    </>
                  ) : (
                    <>
                      <Share2 className="h-4 w-4 mr-2" />
                      Save to Photos / Share
                    </>
                  )}
                </Button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setReadyJob(null)}
                  data-testid="button-export-another"
                >
                  <RotateCcw className="h-4 w-4 mr-2" />
                  Export Another
                </Button>
                <Button type="button" variant="ghost" onClick={onClose} data-testid="button-close-ready">
                  Done
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-5 py-3">
              <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Video export mode">
                <Button
                  type="button"
                  variant={exportMode === "ai-clip" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setExportMode("ai-clip")}
                  disabled={isExporting}
                  className="justify-center gap-1.5"
                  data-testid="button-mode-ai-clip"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">AI Motion Video</span>
                  {!isPremium && <Lock className="h-3 w-3 opacity-80 shrink-0" />}
                </Button>
                <Button
                  type="button"
                  variant={exportMode === "slideshow" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setExportMode("slideshow")}
                  disabled={isExporting}
                  className="justify-center gap-1.5"
                  data-testid="button-mode-slideshow"
                >
                  <Film className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Slideshow MP4</span>
                </Button>
              </div>

              {isExporting && jobProgress && (
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 space-y-2" data-testid="video-export-progress">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      {jobProgress.stage}
                    </span>
                    <span>{jobProgress.percent}%</span>
                  </div>
                  <Progress value={jobProgress.percent} className="h-2" />
                </div>
              )}

              <div className="bg-muted/50 rounded-lg p-4 space-y-2">
                <h4 className="font-medium text-sm">Video Preview</h4>
                <div className="grid grid-cols-4 gap-1">
                  {framesWithImages.slice(0, 8).map((frame, i) => (
                    <img
                      key={i}
                      src={getImageSrc(frame.image!)}
                      alt={`Frame ${i + 1}`}
                      className="w-full h-12 object-cover rounded"
                      data-testid={`img-preview-frame-${i}`}
                    />
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {exportMode === "ai-clip"
                    ? Number(clipDuration) >= 30
                      ? `Gemini Omni Flash · ${clipDuration}s stitched classroom video (${aspectRatio}, 720p)`
                      : `Gemini Omni Flash · ${clipDuration}s real motion clip with native audio (${aspectRatio})`
                    : `${framesWithImages.length} frames ~ ${estimatedDuration} seconds slideshow`}
                </p>
              </div>

              {exportMode === "ai-clip" && isPremium && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="clip-duration" className="text-xs font-medium">Clip Length</Label>
                    <Select
                      value={clipDuration}
                      onValueChange={(v) => setClipDuration(v as "5" | "8" | "12" | "30" | "60")}
                      disabled={isExporting}
                    >
                      <SelectTrigger id="clip-duration" data-testid="select-clip-duration">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="z-[2147483647]">
                        <SelectItem value="5">5 seconds</SelectItem>
                        <SelectItem value="8">8 seconds (Recommended)</SelectItem>
                        <SelectItem value="12">12 seconds</SelectItem>
                        <SelectItem value="30">30 seconds (3 × 10s)</SelectItem>
                        <SelectItem value="60">60 seconds (4 × 15s)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="clip-aspect" className="text-xs font-medium">Video Format</Label>
                    <Select
                      value={aspectRatio}
                      onValueChange={(v) => setAspectRatio(v as "16:9" | "9:16")}
                      disabled={isExporting}
                    >
                      <SelectTrigger id="clip-aspect" data-testid="select-clip-aspect">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="z-[2147483647]">
                        <SelectItem value="16:9">16:9 Landscape</SelectItem>
                        <SelectItem value="9:16">9:16 Vertical</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}

              {!isPremium && (
                <div className="bg-primary/10 border border-primary/20 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <Crown className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                    <div className="space-y-2">
                      <h4 className="font-medium text-sm">Unlock Premium Video Features</h4>
                      <p className="text-xs text-muted-foreground">
                        Free videos include images only. Upgrade to add:
                      </p>
                      <ul className="text-xs text-muted-foreground space-y-1">
                        <li className="flex items-center gap-2">
                          <Sparkles className="h-3 w-3" /> Real AI Motion Video (Gemini Omni)
                        </li>
                        <li className="flex items-center gap-2">
                          <Volume2 className="h-3 w-3" /> AI Voice Narration
                        </li>
                        <li className="flex items-center gap-2">
                          <Music className="h-3 w-3" /> Background Music
                        </li>
                        <li className="flex items-center gap-2">
                          <Subtitles className="h-3 w-3" /> Subtitles
                        </li>
                      </ul>
                      <Link href="/pricing">
                        <Button size="sm" className="mt-2" data-testid="button-upgrade-video">
                          <Crown className="h-3 w-3 mr-1" />
                          Upgrade from $4.99/week
                        </Button>
                      </Link>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <div className={`flex items-center justify-between ${!isPremium ? "opacity-50" : ""}`}>
                  <div className="flex items-center gap-2">
                    <Volume2 className="h-4 w-4 text-muted-foreground" />
                    <Label htmlFor="narration" className="text-sm font-medium">
                      Include Narration
                    </Label>
                    {!isPremium && <Lock className="h-3 w-3 text-muted-foreground" />}
                  </div>
                  <Switch
                    id="narration"
                    checked={includeNarration}
                    onCheckedChange={setIncludeNarration}
                    disabled={isExporting || !isPremium}
                    data-testid="switch-narration"
                  />
                </div>
                <p className="text-xs text-muted-foreground -mt-2 ml-6">
                  AI reads dialogue and descriptions aloud
                </p>

                {includeNarration && isPremium && (
                  <div className="ml-6 space-y-2">
                    <Label htmlFor="voice" className="text-xs text-muted-foreground">
                      Voice Style
                    </Label>
                    <Select value={voice} onValueChange={setVoice} disabled={isExporting}>
                      <SelectTrigger id="voice" className="w-full" data-testid="select-voice">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="z-[2147483647]">
                        {voiceOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className={`flex items-center justify-between ${!isPremium ? "opacity-50" : ""}`}>
                  <div className="flex items-center gap-2">
                    <Music className="h-4 w-4 text-muted-foreground" />
                    <Label htmlFor="music" className="text-sm font-medium">
                      Background Music
                    </Label>
                    {!isPremium && <Lock className="h-3 w-3 text-muted-foreground" />}
                  </div>
                  <Switch
                    id="music"
                    checked={includeMusic}
                    onCheckedChange={setIncludeMusic}
                    disabled={isExporting || !isPremium}
                    data-testid="switch-music"
                  />
                </div>
                <p className="text-xs text-muted-foreground -mt-2 ml-6">
                  Soft educational background music
                </p>

                <div className={`flex items-center justify-between ${!isPremium ? "opacity-50" : ""}`}>
                  <div className="flex items-center gap-2">
                    <Subtitles className="h-4 w-4 text-muted-foreground" />
                    <Label htmlFor="subtitles" className="text-sm font-medium">
                      Include Subtitles
                    </Label>
                    {!isPremium && <Lock className="h-3 w-3 text-muted-foreground" />}
                  </div>
                  <Switch
                    id="subtitles"
                    checked={includeSubtitles}
                    onCheckedChange={setIncludeSubtitles}
                    disabled={isExporting || !isPremium}
                    data-testid="switch-subtitles"
                  />
                </div>
                <p className="text-xs text-muted-foreground -mt-2 ml-6">
                  Show dialogue and descriptions as text overlay
                </p>
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button variant="outline" onClick={onClose} disabled={isExporting} data-testid="button-cancel">
                Cancel
              </Button>
              <Button
                onClick={handleExport}
                disabled={isExporting || (exportMode === "ai-clip" && !isPremium)}
                data-testid="button-export-video"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {exportMode === "ai-clip" ? "Generating AI Video..." : "Creating..."}
                  </>
                ) : (
                  <>
                    {exportMode === "ai-clip" ? <Sparkles className="h-4 w-4 mr-2" /> : <Download className="h-4 w-4 mr-2" />}
                    {exportMode === "ai-clip"
                      ? "Generate AI Video (MP4)"
                      : isPremium
                        ? "Export Premium Slideshow"
                        : "Export Basic Slideshow"}
                  </>
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
