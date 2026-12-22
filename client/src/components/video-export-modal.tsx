import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, Film, Volume2, Music, Download, Crown, Subtitles, Lock, Sparkles } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useSubscription } from "@/hooks/use-subscription";
import { Link } from "wouter";
import type { StoryboardFrame } from "@shared/schema";

interface VideoExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  content: string;
  storyboardData: {
    title: string;
    description?: string;
    frames: StoryboardFrame[];
  } | null;
}

const voiceOptions = [
  { value: "nova", label: "Nova (Female, Warm)" },
  { value: "alloy", label: "Alloy (Neutral)" },
  { value: "echo", label: "Echo (Male)" },
  { value: "fable", label: "Fable (British)" },
  { value: "onyx", label: "Onyx (Male, Deep)" },
  { value: "shimmer", label: "Shimmer (Female, Expressive)" },
];

export function VideoExportModal({ isOpen, onClose, content, storyboardData }: VideoExportModalProps) {
  const [exportMode, setExportMode] = useState<"ai-clip" | "slideshow">("ai-clip");
  const [clipDuration, setClipDuration] = useState<"5" | "8" | "12">("8");
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16">("16:9");
  const [includeNarration, setIncludeNarration] = useState(true);
  const [includeMusic, setIncludeMusic] = useState(true);
  const [includeSubtitles, setIncludeSubtitles] = useState(false);
  const [voice, setVoice] = useState("nova");
  const [isExporting, setIsExporting] = useState(false);
  const { toast } = useToast();
  const { isPremium } = useSubscription();

  const handleExport = async () => {
    try {
      setIsExporting(true);

      if (exportMode === "ai-clip") {
        if (!isPremium) {
          throw new Error("AI Motion Video is a Premium feature. Switch to Slideshow MP4 or upgrade to Premium.");
        }
        toast({
          title: "Generating AI Motion Video...",
          description: `Rendering your ${clipDuration}-second clip with native audio via Gemini Omni Flash. This usually takes 30–90 seconds.`,
        });

        const parsedStoryboard = (() => {
          try { return JSON.parse(content); } catch { return storyboardData || {}; }
        })();

        const response = await fetch("/api/video/generate-ai-clip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            title: storyboardData?.title || parsedStoryboard?.title || "Educational Lesson",
            prompt: storyboardData?.description || parsedStoryboard?.description || "",
            scenes: (storyboardData?.frames || parsedStoryboard?.frames || []).slice(0, 6).map((f: any) => ({
              description: f?.description,
              dialogue: f?.dialogue,
              action: f?.action,
            })),
            durationSeconds: Number(clipDuration) as 5 | 8 | 12,
            aspectRatio,
            style: parsedStoryboard?.style === "Real Life" ? "real-life" : "animation",
            language: parsedStoryboard?.language || "English",
            includeNarration,
            includeMusic,
            includeSubtitles,
            voice,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.error || "Failed to generate AI video clip");
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `brightboard-ai-video-${Date.now()}.mp4`;
        a.click();
        URL.revokeObjectURL(url);

        toast({
          title: "AI Motion Video downloaded!",
          description: `Your ${clipDuration}-second Gemini Omni Flash MP4 clip with native audio has been saved.`,
        });
        onClose();
        return;
      }
      
      const premiumFeatures = isPremium && (includeNarration || includeMusic || includeSubtitles);
      
      toast({
        title: "Creating video...",
        description: premiumFeatures 
          ? "Generating narration and video. This may take 1-2 minutes." 
          : "Creating video slideshow. Please wait.",
      });

      const response = await fetch("/api/storyboard-to-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          content,
          includeNarration: isPremium ? includeNarration : false,
          includeMusic: isPremium ? includeMusic : false,
          includeSubtitles: isPremium ? includeSubtitles : false,
          voice,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to generate video");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `brightboard-video-${Date.now()}.mp4`;
      a.click();
      URL.revokeObjectURL(url);

      toast({
        title: "Video downloaded!",
        description: isPremium 
          ? "Your premium MP4 video has been saved." 
          : "Your MP4 video has been saved. Upgrade for audio & subtitles!",
      });
      onClose();
    } catch (error: any) {
      toast({
        title: "Export failed",
        description: error.message || "Please try again later.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const framesWithImages = storyboardData?.frames.filter(f => f.image) || [];
  const estimatedDuration = framesWithImages.length * 4;
  
  const getImageSrc = (image: string) => {
    if (image.startsWith('data:') || image.startsWith('http')) {
      return image;
    }
    return `data:image/png;base64,${image}`;
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="h-5 w-5 text-primary" />
            Export Video
            {isPremium && (
              <Badge variant="secondary" className="ml-auto">
                <Crown className="h-3 w-3 mr-1" />
                Premium
              </Badge>
            )}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-4">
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
              <Sparkles className="h-3.5 w-3.5" />
              AI Motion Video
              {!isPremium && <Lock className="h-3 w-3 opacity-80" />}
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
              <Film className="h-3.5 w-3.5" />
              Slideshow MP4
            </Button>
          </div>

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
                ? `Gemini Omni Flash · ${clipDuration}s real motion clip with native audio (${aspectRatio})`
                : `${framesWithImages.length} frames ~ ${estimatedDuration} seconds slideshow`}
            </p>
          </div>

          {exportMode === "ai-clip" && isPremium && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="clip-duration" className="text-xs font-medium">Clip Length</Label>
                <Select value={clipDuration} onValueChange={(v) => setClipDuration(v as "5" | "8" | "12")} disabled={isExporting}>
                  <SelectTrigger id="clip-duration" data-testid="select-clip-duration">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5">5 seconds</SelectItem>
                    <SelectItem value="8">8 seconds (Recommended)</SelectItem>
                    <SelectItem value="12">12 seconds</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="clip-aspect" className="text-xs font-medium">Video Format</Label>
                <Select value={aspectRatio} onValueChange={(v) => setAspectRatio(v as "16:9" | "9:16")} disabled={isExporting}>
                  <SelectTrigger id="clip-aspect" data-testid="select-clip-aspect">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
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
                <Crown className="h-5 w-5 text-primary mt-0.5" />
                <div className="space-y-2">
                  <h4 className="font-medium text-sm">Unlock Premium Video Features</h4>
                  <p className="text-xs text-muted-foreground">
                    Free videos include images only. Upgrade to add:
                  </p>
                  <ul className="text-xs text-muted-foreground space-y-1">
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
            <div className={`flex items-center justify-between ${!isPremium ? 'opacity-50' : ''}`}>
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
                  <SelectContent>
                    {voiceOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className={`flex items-center justify-between ${!isPremium ? 'opacity-50' : ''}`}>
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

            <div className={`flex items-center justify-between ${!isPremium ? 'opacity-50' : ''}`}>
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

        <DialogFooter className="gap-2">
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
      </DialogContent>
    </Dialog>
  );
}
