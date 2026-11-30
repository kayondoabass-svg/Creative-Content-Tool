import { useForm } from "react-hook-form";
import { readReferenceUpload } from "@/lib/reference-upload";
import { usePdfReference } from "@/hooks/use-pdf-reference";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState, useRef, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel } from "@/components/ui/form";
import { Sparkles, Loader2, Upload, X, Image as ImageIcon, Lock, Crown, Mic, MicOff, Square, FileText, CheckSquare } from "lucide-react";
import { useSubscription } from "@/hooks/use-subscription";
import { useOrganizationSettings } from "@/hooks/use-organization-settings";
import { useAuth } from "@/hooks/use-auth";
import { LogoSettings } from "@/components/logo-settings";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import { useTranslation } from "react-i18next";
import type { ContentType, ImageOptions } from "@shared/schema";

interface PromptInputProps {
  selectedType: ContentType;
  onGenerate: (prompt: string, gradeLevel?: string, subject?: string, slideCount?: number, videoOptions?: { length?: string; style?: string; quality?: string }, presentationOptions?: { style?: string; layout?: string; imageStyle?: string; imageQuality?: string; keyPoints?: string[]; documentContext?: string; transition?: string; transitionDelay?: number; tapToReveal?: boolean }, referenceImage?: string, worksheetOptions?: { colorMode?: string; includeImages?: boolean }, imageOptions?: ImageOptions, textOptions?: { style?: string }, activityOptions?: { gameType?: string }, includeLogo?: boolean, mindmapOptions?: { branchCount?: number; layoutStyle?: string; imageStyle?: string; imageQuality?: string; contentStyle?: string; referenceImages?: string[] }, referencePurpose?: "content" | "style" | "edit" | "exact-logo") => void;
  isGenerating: boolean;
  defaultGameType?: string | null;
  externalPrompt?: string | null;
  onReferencesChange?: () => void;
}

const worksheetColorModes = [
  { value: "colored", key: "home.colored" },
  { value: "blackWhite", key: "home.blackAndWhite" },
];

const worksheetTypes = [
  { value: "wordSearch",     emoji: "", label: "Word Search"     },
  { value: "mixed",          emoji: "🎲", label: "Mixed"           },
  { value: "fillBlank",      emoji: "✏️", label: "Fill Blanks"     },
  { value: "pictureGrid",    emoji: "🖼️", label: "Picture Grid"    },
  { value: "multipleChoice", emoji: "🔤", label: "Multiple Choice" },
  { value: "matching",       emoji: "🔗", label: "Matching"        },
  { value: "trueOrFalse",    emoji: "✅", label: "True / False"    },
  { value: "writing",        emoji: "📝", label: "Writing"         },
];

const videoLengths = [
  { value: "30sec", label: "30 sec" },
  { value: "1min", label: "1 min" },
  { value: "2min", label: "2 min" },
  { value: "3min", label: "3 min" },
  { value: "4min", label: "4 min" },
  { value: "5min", label: "5 min" },
  { value: "10min", label: "10 min" },
  { value: "30min", label: "30 min" },
];

const videoLanguages = [
  { value: "en", label: "English" },
  { value: "es", label: "Spanish" },
  { value: "fr", label: "French" },
  { value: "pt", label: "Portuguese" },
  { value: "zh", label: "Mandarin Chinese" },
  { value: "hi", label: "Hindi" },
  { value: "ar", label: "Arabic" },
  { value: "sw", label: "Swahili" },
  { value: "zu", label: "Zulu" },
  { value: "lg", label: "Luganda" },
  { value: "vi", label: "Vietnamese" },
];

const videoStyles = [
  { value: "animation", key: "home.animation" },
  { value: "reallife", key: "home.realLife" },
];

const videoQualities = [
  { value: "2d", label: "2D", premium: false },
  { value: "3d", label: "3D", premium: false },
  { value: "hd", label: "HD", premium: true },
  { value: "4k", label: "4K", premium: true },
];

const presentationStyles = [
  { value: "textAndImages", key: "home.textAndImages" },
  { value: "imagesOnly", key: "home.imagesOnly" },
  { value: "textOnly", key: "home.textOnly" },
];

const presentationLayouts = [
  { value: "single", key: "home.singleImage" },
  { value: "grid", key: "home.imageGrid" },
  { value: "infographic", label: "Infographic", key: "" },
];

const presentationImageStyles = [
  { value: "animation", key: "home.animation" },
  { value: "reallife", key: "home.realLife" },
];

const presentationImageQualities = [
  { value: "2d", label: "2D", premium: false },
  { value: "3d", label: "3D", premium: false },
  { value: "hd", label: "HD", premium: true },
  { value: "4k", label: "4K", premium: true },
];

const presentationTransitions = [
  { value: "none", key: "home.none" },
  { value: "fade", key: "home.fade" },
  { value: "slide", key: "home.slide" },
  { value: "zoom", key: "home.zoom" },
  { value: "flip", key: "home.flip" },
];

const gradeLevelKeys = [
  { value: "Pre-K", key: "grades.preschool" },
  { value: "Kindergarten", key: "grades.kindergarten" },
  { value: "1st Grade", key: "grades.grade1" },
  { value: "2nd Grade", key: "grades.grade2" },
  { value: "3rd Grade", key: "grades.grade3" },
  { value: "4th Grade", key: "grades.grade4" },
  { value: "5th Grade", key: "grades.grade5" },
  { value: "6th Grade", key: "grades.grade6" },
  { value: "7th Grade", key: "grades.grade7" },
  { value: "8th Grade", key: "grades.grade8" },
  { value: "High School", key: "grades.high" },
];

const subjectKeys = [
  { value: "Reading", key: "subjects.reading" },
  { value: "Math", key: "subjects.math" },
  { value: "Science", key: "subjects.science" },
  { value: "Social Studies", key: "subjects.social" },
  { value: "Art", key: "subjects.art" },
  { value: "Music", key: "subjects.music" },
  { value: "Physical Education", key: "subjects.pe" },
  { value: "Language Arts", key: "subjects.languageArts" },
  { value: "STEM", key: "subjects.stem" },
  { value: "Life Skills", key: "subjects.lifeSkills" },
];


// Image generation options (for Educational Images)
const imageStyles = [
  { value: "animation", key: "home.animation" },
  { value: "reallife", key: "home.realLife" },
];

const imageQualities = [
  { value: "2d", label: "2D", premium: false },
  { value: "3d", label: "3D", premium: false },
  { value: "hd", label: "HD", premium: true },
  { value: "4k", label: "4K", premium: true },
];

const imageLayouts = [
  { value: "single", key: "home.singleImage" },
  { value: "grid", key: "home.gridFourImages" },
];

const textStyles = [
  { value: "story", key: "home.story" },
  { value: "explanation", key: "home.explanation" },
  { value: "poem", key: "home.poem" },
  { value: "dialogue", key: "home.dialogue" },
];

const gameTypes = [
  { value: "luckySpinner", key: "home.luckySpinner", descKey: "home.spinWheelDesc" },
  { value: "mysteryBox", key: "home.mysteryBox", descKey: "home.mysteryBoxDesc" },
  { value: "memoryMatch", key: "home.memoryMatch", descKey: "home.memoryMatchDesc" },
  { value: "quickCatch", key: "home.quickCatch", descKey: "home.quickCatchDesc" },
  { value: "factOrFib", key: "home.factOrFib", descKey: "home.factOrFibDesc" },
  { value: "wordHunt", key: "home.wordHunt", descKey: "home.wordHuntDesc" },
  { value: "letterRescue", key: "home.letterRescue", descKey: "home.letterRescueDesc" },
  { value: "treasureChest", key: "home.treasureChest", descKey: "home.treasureChestDesc" },
  { value: "letterScramble", key: "home.letterScramble", descKey: "home.letterScrambleDesc" },
  { value: "popAndLearn", key: "home.popAndLearn", descKey: "home.popAndLearnDesc" },
  { value: "brainBattle", key: "home.brainBattle", descKey: "home.brainBattleDesc" },
  { value: "missingPiece", key: "home.missingPiece", descKey: "home.missingPieceDesc" },
];

const formSchema = z.object({
  prompt: z.string().min(1, "Please describe what you want to create").max(2000),
  gradeLevel: z.string().optional(),
  subject: z.string().optional(),
  slideCount: z.string().optional(),
  // Image options
  imageStyle: z.enum(["animation", "reallife"]).optional(),
  imageQuality: z.enum(["2d", "3d", "hd", "4k"]).optional(),
  imageLayout: z.enum(["single", "grid"]).optional(),
  // Text options
  textStyle: z.string().optional(),
  // Game type options
  gameType: z.string().optional(),
  // Video options
  videoLength: z.string().optional(),
  videoStyle: z.string().optional(),
  videoQuality: z.string().optional(),
  videoLanguage: z.string().optional(),
  presentationStyle: z.string().optional(),
  presentationLayout: z.string().optional(),
  presentationImageStyle: z.string().optional(),
  presentationImageQuality: z.string().optional(),
  // Premium features
  presentationTransition: z.string().optional(),
  presentationTransitionDelay: z.string().optional(),
  presentationTapToReveal: z.boolean().optional(),
  worksheetColorMode: z.string().optional(),
  worksheetIncludeImages: z.boolean().optional(),
  worksheetType: z.string().optional(),
  // Mindmap options
  mindmapBranchCount: z.string().optional(),
  mindmapLayoutStyle: z.string().optional(),
  mindmapImageStyle: z.string().optional(),
  mindmapImageQuality: z.string().optional(),
  mindmapContentStyle: z.string().optional(),
  // Logo toggle (applies to all visual content)
  includeLogo: z.boolean().optional(),
});

type FormValues = z.infer<typeof formSchema>;

export function PromptInput({ selectedType, onGenerate, isGenerating, defaultGameType, externalPrompt, onReferencesChange }: PromptInputProps) {
  const { t } = useTranslation();
  const { isPremium } = useSubscription();
  const { user } = useAuth();
  const { data: organization, isLoading: isLoadingLogo, isError: logoLoadFailed, refetch: reloadLogo } = useOrganizationSettings(selectedType === "image");
  const [usingSavedLogo, setUsingSavedLogo] = useState(false);
  const [referenceImage, setReferenceImage] = useState<string | null>(null);
  const [referencePurpose, setReferencePurpose] = useState<"content" | "style" | "edit">("content");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [logoMode, setLogoMode] = useState<"creative" | "exact">("creative");
  const [logoPosition, setLogoPosition] = useState<NonNullable<ImageOptions["logoPosition"]>>("auto");
  const [logoWidthPercent, setLogoWidthPercent] = useState(20);
  const [logoMarginPercent, setLogoMarginPercent] = useState(4);
  const [isReadingImage, setIsReadingImage] = useState(false);
  const [referenceError, setReferenceError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prevSelectedType = useRef(selectedType);
  const previousUserId = useRef(user?.id);
  const uploadVersion = useRef(0);
  const keyPointVersion = useRef(0);
  const slotVersions = useRef<number[]>([0, 0, 0, 0]);
  const mounted = useRef(true);
  const [pendingSlots, setPendingSlots] = useState<string[]>([]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; uploadVersion.current++; keyPointVersion.current++; slotVersions.current = slotVersions.current.map(v => v + 1); };
  }, []);

  useEffect(() => {
    if (previousUserId.current !== user?.id) {
      previousUserId.current = user?.id;
      setReferenceImage(null);
      setImagePreview(null);
      setUsingSavedLogo(false);
      setLogoMode("creative");
    }
  }, [user?.id]);

  const [mindmapCentralTopic, setMindmapCentralTopic] = useState("");
  const [mindmapBranches, setMindmapBranches] = useState("");
  const [mindmapKeyPoints, setMindmapKeyPoints] = useState("");
  const [mindmapImages, setMindmapImages] = useState<(string | null)[]>([null]);
  const [mindmapImageSlots, setMindmapImageSlots] = useState<1 | 4>(1);
  const mindmapImageRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Key points suggestion state
  const [keyPointSuggestions, setKeyPointSuggestions] = useState<string[]>([]);
  const [selectedKeyPoints, setSelectedKeyPoints] = useState<Set<string>>(new Set());
  const [isSuggestingKeyPoints, setIsSuggestingKeyPoints] = useState(false);

  // Game template for presentation generator
  const [gameTemplate, setGameTemplate] = useState<string>("");

  // PDF upload state for presentations
  const pdf = usePdfReference(JSON.stringify([user?.id ?? null, selectedType]), onReferencesChange);
  const pdfFileName = pdf.state.name;
  const isExtractingPdf = pdf.state.status === "reading";
  const pdfContext = pdf.state.status === "ready" ? pdf.state.text : null;
  const pdfInputRef = useRef<HTMLInputElement>(null);
  
  const {
    isListening,
    transcript,
    interimTranscript,
    error: speechError,
    isSupported: speechSupported,
    startListening,
    stopListening,
    resetTranscript,
  } = useSpeechRecognition();

  // Attachments belong to the selected tool; do not carry them into another tool.
  if (prevSelectedType.current !== selectedType) {
    prevSelectedType.current = selectedType;
    uploadVersion.current++;
    keyPointVersion.current++;
    slotVersions.current = slotVersions.current.map(v => v + 1);
    setPendingSlots([]);
    setIsReadingImage(false);
    setReferenceError("");
    setMindmapImages(Array(mindmapImageSlots).fill(null));
    setSelectedKeyPoints(new Set());
    setKeyPointSuggestions([]);
    setIsSuggestingKeyPoints(false);
    if (referenceImage || imagePreview) {
      setReferenceImage(null);
      setImagePreview(null);
      setLogoMode("creative");
      setUsingSavedLogo(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      prompt: "",
      gradeLevel: "",
      subject: "",
      slideCount: isPremium ? "6" : "4",
      // Image options
      imageStyle: "animation",
      imageQuality: isPremium ? "hd" : "2d",
      imageLayout: "single",
      // Text options
      textStyle: "story",
      // Game type options
      gameType: "luckySpinner",
      // Video options
      videoLength: "1min",
      videoStyle: "animation",
      videoQuality: isPremium ? "hd" : "2d",
      videoLanguage: "en",
      presentationStyle: "textAndImages",
      presentationLayout: "single",
      presentationImageStyle: "animation",
      presentationImageQuality: isPremium ? "hd" : "2d",
      presentationTransition: "none",
      presentationTransitionDelay: "0",
      presentationTapToReveal: false,
      worksheetColorMode: "colored",
      worksheetIncludeImages: false,
      worksheetType: "mixed",
      // Mindmap options
      mindmapBranchCount: "5",
      mindmapLayoutStyle: "radial",
      mindmapImageStyle: "animation",
      mindmapImageQuality: isPremium ? "hd" : "2d",
      mindmapContentStyle: "imagesAndText",
      // Logo toggle
      includeLogo: false,
    },
  });

  // Update form prompt when an external prompt (e.g. from quick-start chip) is set
  useEffect(() => {
    if (externalPrompt) {
      form.setValue("prompt", externalPrompt);
    }
  }, [externalPrompt, form]);

  // Update form prompt when voice transcript changes
  useEffect(() => {
    if (transcript) {
      const currentPrompt = form.getValues("prompt");
      const newPrompt = currentPrompt ? `${currentPrompt} ${transcript}` : transcript;
      form.setValue("prompt", newPrompt.trim());
      resetTranscript();
    }
  }, [transcript, form, resetTranscript]);

  useEffect(() => {
    if (defaultGameType && selectedType === "activity") {
      form.setValue("gameType", defaultGameType);
    }
  }, [defaultGameType, selectedType, form]);

  const watchedGradeLevel = form.watch("gradeLevel");
  const slideCountHint = useMemo(() => {
    const map: Record<string, string> = {
      "Pre-K": "3–4",
      "Kindergarten": "3–5",
      "1st Grade": "4–6",
      "2nd Grade": "4–6",
      "3rd Grade": "6–8",
      "4th Grade": "6–8",
      "5th Grade": "6–8",
      "6th Grade": "8–10",
      "7th Grade": "8–10",
      "8th Grade": "8–10",
      "High School": "10–15",
    };
    return watchedGradeLevel ? map[watchedGradeLevel] ?? null : null;
  }, [watchedGradeLevel]);

  useEffect(() => {
    if (selectedType === "mindmap" && mindmapCentralTopic.trim()) {
      let builtPrompt = mindmapCentralTopic.trim();
      if (mindmapBranches.trim()) builtPrompt += `\nMain Branches: ${mindmapBranches.trim()}`;
      if (mindmapKeyPoints.trim()) builtPrompt += `\nKey Details: ${mindmapKeyPoints.trim()}`;
      form.setValue("prompt", builtPrompt);
    } else if (selectedType === "mindmap") {
      form.setValue("prompt", "");
    }
  }, [mindmapCentralTopic, mindmapBranches, mindmapKeyPoints, selectedType, form]);

  const handleMindmapImageUpload = async (slotIndex: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert("Image too large. Please use an image under 10MB.");
      return;
    }
    const uploadType = selectedType;
    setReferenceError("");
    const version = ++slotVersions.current[slotIndex];
    const pending = `${slotIndex}:${version}`;
    setPendingSlots(old => [...old, pending]);
    setMindmapImages(old => old.map((value, index) => index === slotIndex ? null : value));
    onReferencesChange?.();
    try {
      const base64 = await readReferenceUpload(file);
      if (!mounted.current || prevSelectedType.current !== uploadType || slotVersions.current[slotIndex] !== version) return;
      setMindmapImages(prev => {
        if (prev.some((value, index) => index !== slotIndex && value === base64)) {
          alert("This reference is already attached in another slot.");
          return prev;
        }
        const updated = [...prev];
        updated[slotIndex] = base64;
        return updated;
      });
    } catch (error) {
      if (mounted.current && slotVersions.current[slotIndex] === version) setReferenceError(error instanceof Error ? error.message : "Unable to read this reference.");
    } finally {
      if (mounted.current) setPendingSlots(old => old.filter(value => value !== pending));
    }
  };

  const removeMindmapImage = (slotIndex: number) => {
    slotVersions.current[slotIndex]++;
    setPendingSlots(old => old.filter(value => !value.startsWith(`${slotIndex}:`)));
    onReferencesChange?.();
    setMindmapImages(prev => {
      const updated = [...prev];
      updated[slotIndex] = null;
      return updated;
    });
    if (mindmapImageRefs.current[slotIndex]) {
      mindmapImageRefs.current[slotIndex]!.value = "";
    }
  };

  const handleMindmapSlotChange = (slots: 1 | 4) => {
    slotVersions.current = slotVersions.current.map(v => v + 1);
    setPendingSlots([]);
    onReferencesChange?.();
    setMindmapImageSlots(slots);
    setMindmapImages(Array(slots).fill(null));
    mindmapImageRefs.current.forEach(ref => { if (ref) ref.value = ""; });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        alert("Image too large. Please use an image under 10MB.");
        e.target.value = "";
        return;
      }
      const uploadType = selectedType;
      setReferenceError("");
      const version = ++uploadVersion.current;
      onReferencesChange?.();
      setReferenceImage(null);
      setImagePreview(null);
      setIsReadingImage(true);
      try {
        const base64 = await readReferenceUpload(file);
        if (!mounted.current || prevSelectedType.current !== uploadType || uploadVersion.current !== version) return;
        setReferenceImage(base64);
        setImagePreview(base64);
        setUsingSavedLogo(false);
      } catch (error) {
        if (mounted.current && uploadVersion.current === version) setReferenceError(error instanceof Error ? error.message : "Unable to read this image.");
      } finally { if (mounted.current && uploadVersion.current === version) setIsReadingImage(false); }
    }
  };

  const clearImage = () => {
    uploadVersion.current++;
    setIsReadingImage(false);
    setReferenceError("");
    onReferencesChange?.();
    setReferenceImage(null);
    setImagePreview(null);
    setLogoMode("creative");
    setUsingSavedLogo(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSuggestKeyPoints = async () => {
    const topic = form.getValues("prompt");
    if (!topic.trim()) return;
    const version = ++keyPointVersion.current;
    const current = () => mounted.current && keyPointVersion.current === version && form.getValues("prompt") === topic;
    setKeyPointSuggestions([]);
    setSelectedKeyPoints(new Set());
    onReferencesChange?.();
    setIsSuggestingKeyPoints(true);
    try {
      const res = await fetch("/api/suggest-key-points", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic,
          gradeLevel: form.getValues("gradeLevel"),
          subject: form.getValues("subject"),
        }),
      });
      const data = await res.json();
      if (!current()) return;
      if (!res.ok || !Array.isArray(data.points) || data.points.length > 30 || !data.points.every((p: unknown) => typeof p === "string" && p.trim() && p.length <= 600)) throw new Error("Invalid key point suggestions");
      const points: string[] = data.points.map((p: string) => p.trim());
      setKeyPointSuggestions(points);
      setSelectedKeyPoints(new Set(points));
    } catch {
      if (current()) setKeyPointSuggestions([]);
    } finally {
      if (mounted.current && keyPointVersion.current === version) setIsSuggestingKeyPoints(false);
    }
  };

  const toggleKeyPoint = (point: string) => {
    setSelectedKeyPoints(prev => {
      const next = new Set(prev);
      if (next.has(point)) next.delete(point);
      else next.add(point);
      return next;
    });
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    pdf.select(file);
    e.target.value = "";
  };

  const clearPdf = () => {
    pdf.clear();
    if (pdfInputRef.current) pdfInputRef.current.value = "";
  };

  const onSubmit = (values: FormValues) => {
    if (isGenerating || isReadingImage || pendingSlots.length || pdf.blocked || referenceError) return;
    const boundPdf = pdf.resolve();
    if (!boundPdf.ok) return;
    const slideCount = values.slideCount ? parseInt(values.slideCount) : undefined;
    const videoOptions = selectedType === "storyboard" ? {
      length: values.videoLength,
      style: values.videoStyle,
      quality: values.videoQuality,
      language: values.videoLanguage,
    } : undefined;
    const presentationOptions = selectedType === "presentation" ? {
      style: values.presentationStyle,
      layout: values.presentationLayout,
      imageStyle: values.presentationImageStyle,
      imageQuality: values.presentationImageQuality,
      keyPoints: selectedKeyPoints.size > 0 ? Array.from(selectedKeyPoints) : undefined,
      documentContext: boundPdf.text,
      transition: values.presentationTransition,
      transitionDelay: values.presentationTransitionDelay ? parseFloat(values.presentationTransitionDelay) : undefined,
      tapToReveal: values.presentationTapToReveal,
      gameTemplate: gameTemplate || undefined,
    } : undefined;
    const worksheetOptions = selectedType === "worksheet" ? {
      colorMode: values.worksheetColorMode,
      includeImages: values.worksheetIncludeImages,
      worksheetType: values.worksheetType || "mixed",
    } : undefined;
    const imageOptions: ImageOptions | undefined = selectedType === "image" ? {
      style: values.imageStyle,
      quality: values.imageQuality,
      layout: values.imageLayout,
      ...(referenceImage ? {
        logoMode,
        logoPosition,
        logoWidthPercent,
        logoMarginPercent,
      } : {}),
    } : undefined;
    const textOptions = selectedType === "text" ? {
      style: values.textStyle,
    } : undefined;
    const activityOptions = selectedType === "activity" ? {
      gameType: values.gameType,
    } : undefined;
    const mindmapOptions = selectedType === "mindmap" ? {
      branchCount: values.mindmapBranchCount ? parseInt(values.mindmapBranchCount) : 5,
      layoutStyle: values.mindmapLayoutStyle,
      imageStyle: values.mindmapImageStyle,
      imageQuality: values.mindmapImageQuality,
      contentStyle: values.mindmapContentStyle,
      referenceImages: mindmapImages.filter((img): img is string => img !== null),
    } : undefined;
    
    onGenerate(
      values.prompt.trim(),
      values.gradeLevel || undefined,
      values.subject || undefined,
      slideCount,
      videoOptions,
      presentationOptions,
      referenceImage || undefined,
      worksheetOptions,
      imageOptions,
      textOptions,
      activityOptions,
      values.includeLogo || false,
      mindmapOptions,
      selectedType === "image" && logoMode === "exact" ? "exact-logo" : selectedType !== "image" && referencePurpose === "edit" ? "content" : referencePurpose,
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && e.metaKey && !isGenerating) {
      form.handleSubmit(onSubmit)();
    }
  };

  return (
    <Card className="p-4 sm:p-5">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {referenceError && <div role="alert" className="rounded-md border border-destructive p-3 text-sm">
            <p>{referenceError} This reference has not been used.</p>
            <Button type="button" variant="outline" onClick={() => { setReferenceError(""); onReferencesChange?.(); }}>Remove failed reference</Button>
          </div>}
          <div className="flex flex-wrap items-center gap-3">
            <FormField
              control={form.control}
              name="gradeLevel"
              render={({ field }) => (
                <FormItem>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger className="w-[130px]" data-testid="select-grade-level">
                        <SelectValue placeholder={t('home.gradeLevel')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {gradeLevelKeys.map((level) => (
                        <SelectItem key={level.value} value={level.value}>
                          {t(level.key)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="subject"
              render={({ field }) => (
                <FormItem>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger className="w-[130px]" data-testid="select-subject">
                        <SelectValue placeholder={t('home.subject')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {subjectKeys.map((subj) => (
                        <SelectItem key={subj.value} value={subj.value}>
                          {t(subj.key)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormItem>
              )}
            />

            {selectedType === "presentation" && (
              <FormField
                control={form.control}
                name="slideCount"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.slideCount')}:</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={3}
                        max={isPremium ? 20 : 4}
                        className="w-[70px]"
                        data-testid="input-slide-count"
                        {...field}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          if (!isPremium && val > 4) {
                            field.onChange("4");
                          } else {
                            field.onChange(e.target.value);
                          }
                        }}
                      />
                    </FormControl>
                    {slideCountHint && (
                      <span className="text-xs text-muted-foreground whitespace-nowrap" data-testid="text-slide-count-hint">
                        Suggested: {slideCountHint}
                      </span>
                    )}
                    {!isPremium && (
                      <a href="/pricing" className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400 whitespace-nowrap hover:underline" data-testid="link-slide-limit-upgrade">
                        <Lock className="w-3 h-3" />
                        Max 4 free
                      </a>
                    )}
                  </FormItem>
                )}
              />
            )}

            {selectedType === "mindmap" && (
              <FormField
                control={form.control}
                name="mindmapBranchCount"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">Branches:</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={3}
                        max={8}
                        className="w-[70px]"
                        data-testid="input-branch-count"
                        {...field}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          if (val > 8) field.onChange("8");
                          else if (val < 3) field.onChange("3");
                          else field.onChange(e.target.value);
                        }}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            )}

            {/* Logo toggle for visual content */}
            {(selectedType === "image" || selectedType === "presentation" || selectedType === "storyboard" || selectedType === "worksheet" || selectedType === "mindmap") && (
              <FormField
                control={form.control}
                name="includeLogo"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormControl>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <div 
                          className={`relative w-10 h-5 rounded-full transition-colors ${field.value ? 'bg-primary' : 'bg-muted'}`}
                          onClick={() => field.onChange(!field.value)}
                          data-testid="toggle-include-logo"
                        >
                          <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${field.value ? 'translate-x-5' : ''}`} />
                        </div>
                        <span className="text-sm text-muted-foreground whitespace-nowrap">{t('home.addLogo')}</span>
                      </label>
                    </FormControl>
                  </FormItem>
                )}
              />
            )}
          </div>

          {/* Image options */}
          {selectedType !== "image" && selectedType !== "mindmap" && (
            <div className="rounded-lg border border-dashed p-4 space-y-3">
              <p className="text-sm font-medium">Reference image</p>
              <p className="text-xs text-muted-foreground">Use a photo as lesson content or style inspiration. Unclear text will be flagged, not silently copied.</p>
              <input aria-label="Upload lesson reference" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImageUpload} disabled={isGenerating || isReadingImage} />
              {imagePreview && <div className="flex gap-3 items-center"><img src={imagePreview} alt="Lesson reference" className="h-20 w-20 object-contain" /><Button type="button" variant="outline" onClick={clearImage}>Remove reference</Button></div>}
            </div>
          )}
          {(referenceImage || mindmapImages.some(Boolean)) && !(selectedType === "image" && logoMode === "exact") && <div className="space-y-2">
            <label htmlFor="reference-purpose" className="text-sm font-medium">How should the reference be used?</label>
            <select id="reference-purpose" className="w-full rounded-md border bg-background p-2 text-sm" value={selectedType !== "image" && referencePurpose === "edit" ? "content" : referencePurpose} onChange={e => { setReferencePurpose(e.target.value as typeof referencePurpose); onReferencesChange?.(); }} disabled={isGenerating}>
              <option value="content">Use its content · create new material</option>
              <option value="style">Use its style · not its wording or answers</option>
              {selectedType === "image" && <option value="edit">Edit this image · follow my changes</option>}
            </select>
          </div>}
          {selectedType === "image" && (
            <div className="flex flex-wrap items-center gap-3 p-3 bg-muted/50 rounded-lg">
              <p className="w-full text-xs text-muted-foreground">Charts keep software-set letters, number names and order. Real-life creates photo-style artwork, with a separate picture for every alphabet entry; 3D creates dimensional artwork. Alphabet artwork can require up to 26 images and take longer. Review generated pictures before teaching. HD/4K sizes the completed chart download, including four-image grids. Explicit reference edits are not certified.</p>
              <p className="w-full text-xs text-muted-foreground">For checked puzzle grids, exercises and answer keys, choose Worksheet → Word Search; those puzzles can be downloaded and shared.</p>
              <FormField
                control={form.control}
                name="imageStyle"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.style')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[110px]" data-testid="select-image-style">
                          <SelectValue placeholder={t('home.style')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {imageStyles.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {t(s.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="imageQuality"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.quality')}:</FormLabel>
                    <Select 
                      onValueChange={(val) => {
                        const option = imageQualities.find(q => q.value === val);
                        if (!isPremium && option?.premium) return;
                        field.onChange(val);
                      }} 
                      value={!isPremium && imageQualities.find(q => q.value === field.value)?.premium ? "2d" : field.value}
                    >
                      <FormControl>
                        <SelectTrigger className="w-[100px]" data-testid="select-image-quality">
                          <SelectValue placeholder={t('home.quality')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {imageQualities.map((q) => (
                          <SelectItem 
                            key={q.value} 
                            value={q.value}
                            disabled={q.premium && !isPremium}
                          >
                            {q.label} {q.premium && !isPremium && <Lock className="w-3 h-3 inline ml-1" />}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="imageLayout"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.layout')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[130px]" data-testid="select-image-layout">
                          <SelectValue placeholder={t('home.layout')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {imageLayouts.map((l) => (
                          <SelectItem key={l.value} value={l.value}>
                            {t(l.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
            </div>
          )}

          {selectedType === "image" && (
            <div className="rounded-lg border border-dashed p-4 space-y-3" data-testid="image-attachment-section">
              <div>
                <p className="text-sm font-medium">{t("home.imageAttachmentTitle")}</p>
                <p className="text-xs text-muted-foreground mt-1">{t("home.imageAttachmentHint")}</p>
              </div>
              <input type="file" ref={fileInputRef} accept="image/png,image/jpeg,image/webp" onChange={handleImageUpload} disabled={isGenerating || isReadingImage} className="hidden" data-testid="input-image-attachment" />
              <div className="space-y-2 rounded-lg border p-3" data-testid="saved-organisation-logo">
                <p className="text-sm font-medium">Saved organisation logo</p>
                {isLoadingLogo ? <p className="text-xs text-muted-foreground">Loading your logo…</p> : logoLoadFailed ? (
                  <div className="text-sm">
                    Could not load your saved logo.
                    <Button type="button" variant="ghost" onClick={() => reloadLogo()}>Try again</Button>
                  </div>
                ) : organization?.logo ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <img src={organization.logo} alt={`${organization.name || "Your organisation"} saved logo`} className="h-16 w-24 rounded border bg-muted object-contain" data-testid="img-saved-organisation-logo" />
                    <Button type="button" variant="outline" disabled={isGenerating || isReadingImage} data-testid="button-use-saved-logo" onClick={() => {
                      uploadVersion.current++;
                      onReferencesChange?.();
                      setReferenceImage(organization.logo!);
                      setImagePreview(organization.logo!);
                      setUsingSavedLogo(true);
                      setLogoMode("exact");
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}>{usingSavedLogo ? "Use latest saved logo" : "Use saved logo"}</Button>
                  </div>
                ) : <p className="text-xs text-muted-foreground">{user ? "No saved logo yet. Save one in logo settings, or upload an image below." : "Sign in to use a private saved organisation logo. You can still upload a reference below."}</p>}
                {user && <LogoSettings />}
                <p className="text-xs text-muted-foreground">Only added when you choose it. Logo settings replace or remove your saved copy; removing the attachment below affects this design only.</p>
              </div>
              {imagePreview ? (
                <div className="flex items-center gap-3">
                  <img src={imagePreview} alt="Attached image or logo" className="h-20 w-20 object-contain rounded-lg border bg-white" data-testid="img-image-attachment" />
                  <div className="text-xs text-muted-foreground">{usingSavedLogo ? "Saved logo selected for this design" : "Uploaded reference selected"}</div>
                  <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isGenerating || isReadingImage} data-testid="button-replace-image-attachment">Replace upload</Button>
                  <Button type="button" variant="outline" size="sm" onClick={clearImage} disabled={isGenerating} data-testid="button-remove-image-attachment"><X className="h-4 w-4 mr-2" />{t("home.removeAttachment")}</Button>
                </div>
              ) : (
                <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={isGenerating || isReadingImage} data-testid="button-attach-image"><Upload className="h-4 w-4 mr-2" />{isReadingImage ? t("home.loadingAttachment") : t("home.attachImage")}</Button>
              )}
              <p className="text-xs text-muted-foreground">{t("home.imageAttachmentExample")}</p>
              {referenceImage && (
                <div className="space-y-4 rounded-lg border bg-muted/30 p-4" data-testid="image-logo-options">
                  <div>
                    <p className="text-sm font-medium">How should this reference be used?</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Choose a creative reference for inspiration, or place the original logo pixels without redrawing them.
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setLogoMode("creative")}
                      aria-pressed={logoMode === "creative"}
                      data-testid="button-logo-mode-creative"
                      className={`rounded-md border p-3 text-left transition-colors ${logoMode === "creative" ? "border-primary bg-primary/5" : "hover:border-primary/40"}`}
                    >
                      <span className="block text-sm font-medium">Creative reference</span>
                      <span className="mt-1 block text-xs text-muted-foreground">Use the image as inspiration, as before.</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogoMode("exact")}
                      aria-pressed={logoMode === "exact"}
                      data-testid="button-logo-mode-exact"
                      className={`rounded-md border p-3 text-left transition-colors ${logoMode === "exact" ? "border-primary bg-primary/5" : "hover:border-primary/40"}`}
                    >
                      <span className="block text-sm font-medium">Exact logo</span>
                      <span className="mt-1 block text-xs text-muted-foreground">Composite the original pixels; do not redraw.</span>
                    </button>
                  </div>
                  {logoMode === "exact" && (
                    <div className="space-y-4 border-t pt-4" data-testid="exact-logo-controls">
                      <p className="text-xs text-muted-foreground">
                        The logo’s aspect ratio and transparency are preserved. PNG transparency is recommended; JPEG files retain their background.
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Adjust the saved logo later without another generation. Private editing sources are kept for up to 24 hours, limited to 48MB per design and 128MB per account. Designs above the source limit are saved without logo adjustment. Generating more designs may remove the oldest editing sources, but not their finished images.
                      </p>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <div className="space-y-2">
                          <label htmlFor="exact-logo-position" className="text-xs font-medium">Position</label>
                          <Select value={logoPosition} onValueChange={(value) => setLogoPosition(value as NonNullable<ImageOptions["logoPosition"]>)}>
                            <SelectTrigger id="exact-logo-position" data-testid="select-exact-logo-position">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="auto">Auto (follow prompt)</SelectItem>
                              <SelectItem value="top-left">Top left</SelectItem>
                              <SelectItem value="top-center">Top center</SelectItem>
                              <SelectItem value="top-right">Top right</SelectItem>
                              <SelectItem value="center-left">Center left</SelectItem>
                              <SelectItem value="center">Center</SelectItem>
                              <SelectItem value="center-right">Center right</SelectItem>
                              <SelectItem value="bottom-left">Bottom left</SelectItem>
                              <SelectItem value="bottom-center">Bottom center</SelectItem>
                              <SelectItem value="bottom-right">Bottom right</SelectItem>
                            </SelectContent>
                          </Select>
                          <p className="text-[10px] text-muted-foreground">Auto recognises common positions such as “top right” in your prompt; otherwise it uses top right. Choose a position to override it.</p>
                        </div>
                        <div className="space-y-2">
                          <label htmlFor="exact-logo-width" className="flex justify-between text-xs font-medium">
                            <span>Logo width</span><span>{logoWidthPercent}%</span>
                          </label>
                          <input
                            id="exact-logo-width"
                            type="range"
                            min={5}
                            max={40}
                            step={1}
                            value={logoWidthPercent}
                            onChange={(event) => setLogoWidthPercent(Number(event.target.value))}
                            className="w-full accent-primary"
                            data-testid="range-exact-logo-width"
                          />
                          <div className="flex justify-between text-[10px] text-muted-foreground"><span>5%</span><span>40%</span></div>
                        </div>
                        <div className="space-y-2">
                          <label htmlFor="exact-logo-margin" className="flex justify-between text-xs font-medium">
                            <span>Edge margin</span><span>{logoMarginPercent}%</span>
                          </label>
                          <input
                            id="exact-logo-margin"
                            type="range"
                            min={0}
                            max={15}
                            step={1}
                            value={logoMarginPercent}
                            onChange={(event) => setLogoMarginPercent(Number(event.target.value))}
                            className="w-full accent-primary"
                            data-testid="range-exact-logo-margin"
                          />
                          <div className="flex justify-between text-[10px] text-muted-foreground"><span>0%</span><span>15%</span></div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Mind map options */}
          {selectedType === "mindmap" && (
            <div className="space-y-3 p-3 bg-muted/50 rounded-lg">
              {/* Layout style — three visual categories */}
              <FormField
                control={form.control}
                name="mindmapLayoutStyle"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs text-muted-foreground font-medium uppercase tracking-wide mb-2 block">Map Style</FormLabel>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        {
                          value: "radial", label: "Radial", desc: "Colorful spider map",
                          preview: (
                            <svg viewBox="0 0 56 56" width="52" height="52" aria-hidden="true">
                              <circle cx="28" cy="28" r="7" fill="#1769c2"/>
                              {[0,60,120,180,240,300].map((deg, i) => {
                                const r = deg * Math.PI / 180;
                                const colors = ["#e879f9","#f97316","#10b981","#3b82f6","#f59e0b","#ef4444"];
                                const x2 = 28 + Math.sin(r)*18, y2 = 28 - Math.cos(r)*18;
                                const x3 = 28 + Math.sin(r)*26, y3 = 28 - Math.cos(r)*26;
                                return <g key={i}><line x1={28} y1={28} x2={x2} y2={y2} stroke={colors[i]} strokeWidth="1.5"/><circle cx={x3} cy={y3} r="4" fill={colors[i]}/></g>;
                              })}
                            </svg>
                          ),
                        },
                        {
                          value: "sketch", label: "Sketch", desc: "Hand-drawn style",
                          preview: (
                            <svg viewBox="0 0 56 56" width="52" height="52" aria-hidden="true">
                              <rect x="18" y="22" width="20" height="12" rx="3" fill="#fef3c7" stroke="#92400e" strokeWidth="1.5" transform="rotate(-1 28 28)"/>
                              <path d="M38 25 Q46 16 48 10" stroke="#92400e" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeDasharray="2 1"/>
                              <rect x="42" y="5" width="12" height="8" rx="2" fill="#fde68a" stroke="#92400e" strokeWidth="1"/>
                              <path d="M18 25 Q10 16 8 10" stroke="#b45309" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeDasharray="2 1"/>
                              <rect x="2" y="5" width="12" height="8" rx="2" fill="#fde68a" stroke="#b45309" strokeWidth="1"/>
                              <path d="M28 34 Q28 44 28 48" stroke="#92400e" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeDasharray="2 1"/>
                              <rect x="22" y="48" width="12" height="7" rx="2" fill="#fde68a" stroke="#92400e" strokeWidth="1"/>
                            </svg>
                          ),
                        },
                        {
                          value: "infographic", label: "Infographic", desc: "Bold circles",
                          preview: (
                            <svg viewBox="0 0 56 56" width="52" height="52" aria-hidden="true">
                              <circle cx="28" cy="8" r="6" fill="#1769c2"/>
                              <line x1="28" y1="14" x2="28" y2="20" stroke="#a78bfa" strokeWidth="2"/>
                              <circle cx="28" cy="26" r="6" fill="#10b981"/>
                              <line x1="28" y1="32" x2="28" y2="38" stroke="#6ee7b7" strokeWidth="2"/>
                              <circle cx="28" cy="44" r="6" fill="#f97316"/>
                              <rect x="10" y="22" width="12" height="8" rx="2" fill="#f3f4f6" stroke="#d1d5db" strokeWidth="1"/>
                              <rect x="34" y="22" width="12" height="8" rx="2" fill="#f3f4f6" stroke="#d1d5db" strokeWidth="1"/>
                              <line x1="22" y1="26" x2="22" y2="26" stroke="#10b981" strokeWidth="1"/>
                            </svg>
                          ),
                        },
                        {
                          value: "pictureboard", label: "Picture Board", desc: "Vocabulary cards",
                          preview: (
                            <svg viewBox="0 0 56 56" width="52" height="52" aria-hidden="true">
                              {[[4,4],[30,4],[4,30],[30,30]].map(([x,y],i) => {
                                const colors = ["#dbeafe","#fce7f3","#d1fae5","#fef3c7"];
                                return (
                                  <g key={i}>
                                    <rect x={x} y={y} width="22" height="22" rx="3" fill={colors[i]} stroke="#e5e7eb" strokeWidth="1"/>
                                    <rect x={x+3} y={y+3} width="16" height="11" rx="2" fill={colors[i]} stroke="#9ca3af" strokeWidth="0.8"/>
                                    <rect x={x+3} y={y+15} width="16" height="4" rx="1" fill="#6b7280" opacity="0.3"/>
                                  </g>
                                );
                              })}
                            </svg>
                          ),
                        },
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          data-testid={`btn-mindmap-layout-${opt.value}`}
                          onClick={() => field.onChange(opt.value)}
                          className={`flex flex-col items-center gap-1 p-2 rounded-lg border-2 transition-all text-center ${
                            field.value === opt.value
                              ? "border-primary bg-primary/10"
                              : "border-muted bg-background hover:border-primary/40"
                          }`}
                        >
                          {opt.preview}
                          <span className="text-xs font-semibold leading-tight">{opt.label}</span>
                          <span className="text-[10px] text-muted-foreground leading-tight">{opt.desc}</span>
                        </button>
                      ))}
                    </div>
                  </FormItem>
                )}
              />

              {/* Image style, quality and content — inline row */}
              <div className="flex flex-wrap items-center gap-3">
                <FormField
                  control={form.control}
                  name="mindmapImageStyle"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2">
                      <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.style')}:</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger className="w-[125px]" data-testid="select-mindmap-image-style">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="animation">{t('home.animation')}</SelectItem>
                          <SelectItem value="reallife">{t('home.realLife')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="mindmapImageQuality"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2">
                      <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.quality')}:</FormLabel>
                      <Select
                        onValueChange={(val) => {
                          if (!isPremium && ['hd', '4k'].includes(val)) return;
                          field.onChange(val);
                        }}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger className="w-[105px]" data-testid="select-mindmap-image-quality">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="2d">2D</SelectItem>
                          <SelectItem value="hd">
                            <span className="flex items-center gap-1">HD {!isPremium && <Lock className="w-3 h-3 text-amber-500" />}</span>
                          </SelectItem>
                          <SelectItem value="4k">
                            <span className="flex items-center gap-1">4K {!isPremium && <Lock className="w-3 h-3 text-amber-500" />}</span>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="mindmapContentStyle"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2">
                      <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.content')}:</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger className="w-[140px]" data-testid="select-mindmap-content-style">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="imagesAndText">{t('home.textAndImages')}</SelectItem>
                          <SelectItem value="textOnly">{t('home.textOnly')}</SelectItem>
                          <SelectItem value="imagesOnly">{t('home.imagesOnly')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
              </div>

              {/* Reference image upload */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Attach Reference Images <span className="normal-case font-normal">(optional — helps AI understand your topic)</span></p>
                  <div className="flex gap-1">
                    {([1, 4] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => handleMindmapSlotChange(n)}
                        className={`px-2 py-0.5 rounded text-xs font-semibold border transition-all ${mindmapImageSlots === n ? "border-primary bg-primary/10 text-primary" : "border-muted text-muted-foreground hover:border-primary/40"}`}
                      >
                        {n} {n === 1 ? "image" : "images"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={`grid gap-2 ${mindmapImageSlots === 4 ? "grid-cols-4" : "grid-cols-1"}`}>
                  {Array.from({ length: mindmapImageSlots }).map((_, i) => (
                    <div key={i} className="relative">
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        ref={(el) => { mindmapImageRefs.current[i] = el; }}
                        onChange={(e) => handleMindmapImageUpload(i, e)}
                      />
                      {mindmapImages[i] ? (
                        <div className="relative rounded-lg overflow-hidden border border-primary/30" style={{ height: mindmapImageSlots === 4 ? 72 : 80 }}>
                          <img src={mindmapImages[i]!} alt={`Reference ${i + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => removeMindmapImage(i)}
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center text-xs hover:bg-black/80"
                          >×</button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => mindmapImageRefs.current[i]?.click()}
                          className="w-full rounded-lg border-2 border-dashed border-muted-foreground/30 hover:border-primary/50 transition-colors flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-primary"
                          style={{ height: mindmapImageSlots === 4 ? 72 : 80 }}
                          data-testid={`button-mindmap-upload-${i}`}
                        >
                          <ImageIcon className="w-5 h-5" />
                          {mindmapImageSlots === 1 && <span className="text-xs">Click to upload</span>}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Text content options */}
          {selectedType === "text" && (
            <div className="flex flex-wrap items-center gap-3 p-3 bg-muted/50 rounded-lg">
              <FormField
                control={form.control}
                name="textStyle"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.format')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[130px]" data-testid="select-text-style">
                          <SelectValue placeholder={t('home.format')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {textStyles.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {t(s.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
            </div>
          )}

          {/* Online Game Type options */}
          {selectedType === "activity" && (
            <div className="flex flex-wrap items-center gap-3 p-3 bg-muted/50 rounded-lg">
              <FormField
                control={form.control}
                name="gameType"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.game')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[180px]" data-testid="select-game-type">
                          <SelectValue placeholder={t('home.selectGameType')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {gameTypes.map((g) => (
                          <SelectItem key={g.value} value={g.value}>
                            <div className="flex flex-col">
                              <span>{t(g.key)}</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
              {form.watch("gameType") && (
                <span className="text-xs text-muted-foreground">
                  {t(gameTypes.find(g => g.value === form.watch("gameType"))?.descKey || '')}
                </span>
              )}
            </div>
          )}

          {selectedType === "presentation" && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <FormField
                control={form.control}
                name="presentationStyle"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.content')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[130px]" data-testid="select-presentation-style">
                          <SelectValue placeholder={t('home.style')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {presentationStyles.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {t(s.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="presentationLayout"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.layout')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[120px]" data-testid="select-presentation-layout">
                          <SelectValue placeholder={t('home.layout')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {presentationLayouts.map((l) => (
                          <SelectItem key={l.value} value={l.value}>
                            {l.key ? t(l.key) : l.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="presentationImageStyle"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.photos')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[110px]" data-testid="select-presentation-image-style">
                          <SelectValue placeholder={t('home.style')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {presentationImageStyles.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {t(s.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="presentationImageQuality"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.quality')}:</FormLabel>
                    <Select 
                      onValueChange={(val) => {
                        const option = presentationImageQualities.find(q => q.value === val);
                        if (!isPremium && option?.premium) return;
                        field.onChange(val);
                      }} 
                      value={!isPremium && presentationImageQualities.find(q => q.value === field.value)?.premium ? "2d" : field.value}
                    >
                      <FormControl>
                        <SelectTrigger className="w-[100px]" data-testid="select-presentation-image-quality">
                          <SelectValue placeholder={t('home.quality')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {presentationImageQualities.map((q) => (
                          <SelectItem 
                            key={q.value} 
                            value={q.value}
                            disabled={q.premium && !isPremium}
                          >
                            {q.label} {q.premium && !isPremium && <Lock className="w-3 h-3 inline ml-1" />}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
            </div>
          )}

          {/* PDF Upload for presentations */}
          {selectedType === "presentation" && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                ref={pdfInputRef}
                type="file"
                accept=".pdf"
                className="hidden"
                onChange={handlePdfUpload}
                disabled={isGenerating}
                data-testid="input-pdf-upload"
              />
              {pdfFileName ? (
                <div className="flex items-center gap-2 bg-blue-500/10 border border-blue-500/30 rounded-lg px-3 py-1.5">
                  <FileText className="w-4 h-4 text-blue-500" />
                  <span className="text-sm text-blue-600 dark:text-blue-400 truncate max-w-[180px]">{pdfFileName}</span>
                  {isExtractingPdf && <Loader2 className="w-3 h-3 animate-spin text-blue-500" />}
                  {!isExtractingPdf && pdfContext && <span className="text-xs text-green-600 dark:text-green-400">✓ Ready</span>}
                  <button type="button" onClick={clearPdf} className="text-muted-foreground hover:text-foreground ml-1" data-testid="button-clear-pdf">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => pdfInputRef.current?.click()}
                  className="h-8 gap-1.5 text-xs border-dashed"
                  data-testid="button-upload-pdf"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Upload PDF
                </Button>
              )}
              {pdfFileName && <Button type="button" variant="outline" size="sm" disabled={isGenerating} onClick={() => pdfInputRef.current?.click()}>Replace PDF</Button>}
              {pdf.state.warnings.length > 0 && <div role="status" className="basis-full rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
                {pdf.state.warnings.map((warning, i) => <p key={i}>{warning}</p>)}
                {pdf.state.status === "confirm" && <Button type="button" variant="outline" onClick={pdf.confirm} className="mt-2">Use readable portion anyway</Button>}
              </div>}
              {pdf.state.error && <p role="alert" className="basis-full text-sm text-destructive">{pdf.state.error} Remove or replace this PDF to continue.</p>}

              {/* Key Points Suggester */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSuggestKeyPoints}
                disabled={isSuggestingKeyPoints || !form.watch("prompt")?.trim()}
                className="h-8 gap-1.5 text-xs"
                data-testid="button-suggest-key-points"
              >
                {isSuggestingKeyPoints ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Key Points
              </Button>
            </div>
          )}

          {/* Game Templates for presentations */}
          {selectedType === "presentation" && (
            <div className="pt-1">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Game Template</span>
                {gameTemplate && (
                  <button type="button" onClick={() => setGameTemplate("")} className="text-xs text-muted-foreground hover:text-foreground underline" data-testid="button-clear-game-template">
                    Clear
                  </button>
                )}
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                {[
                  { id: "vocabularyQuiz",   emoji: "🎯", label: "Vocab Quiz"    },
                  { id: "jeopardy",         emoji: "🏆", label: "Jeopardy"      },
                  { id: "trueOrFalse",      emoji: "✅", label: "True / False"  },
                  { id: "fillInTheBlank",   emoji: "✏️", label: "Fill Blank"    },
                  { id: "pictureMatch",     emoji: "🖼️", label: "Pic Match"     },
                  { id: "spinTheWheel",     emoji: "🎡", label: "Word Wheel"    },
                  { id: "oddOneOut",        emoji: "🔍", label: "Odd One Out"   },
                  { id: "memoryMatch",      emoji: "🧠", label: "Memory Match"  },
                  { id: "hiddenPicture",    emoji: "🎭", label: "Hidden Pic"    },
                ].map(tpl => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setGameTemplate(gameTemplate === tpl.id ? "" : tpl.id)}
                    data-testid={`button-game-tpl-${tpl.id}`}
                    className={`flex-shrink-0 flex flex-col items-center gap-1 px-3 py-2 rounded-xl border-2 text-xs font-medium transition-all ${
                      gameTemplate === tpl.id
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-muted/40 hover:border-primary/50 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span className="text-lg leading-none">{tpl.emoji}</span>
                    <span className="whitespace-nowrap">{tpl.label}</span>
                  </button>
                ))}
              </div>
              {gameTemplate && (
                <p className="text-xs text-primary mt-1.5">
                  ✦ Slides will be structured as a <strong>{
                    { vocabularyQuiz: "Vocabulary Quiz", jeopardy: "Jeopardy Board", trueOrFalse: "True or False Game", fillInTheBlank: "Fill in the Blank", pictureMatch: "Picture & Word Match", spinTheWheel: "Spin the Wheel", oddOneOut: "Odd One Out", memoryMatch: "Memory Match", hiddenPicture: "Hidden Picture" }[gameTemplate]
                  }</strong> game
                </p>
              )}
            </div>
          )}

          {/* Key Points checkboxes */}
          {selectedType === "presentation" && keyPointSuggestions.length > 0 && (
            <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">Select key points to include in your slides:</p>
                <button
                  type="button"
                  className="text-xs text-primary hover:underline"
                  onClick={() => {
                    if (selectedKeyPoints.size === keyPointSuggestions.length) {
                      setSelectedKeyPoints(new Set());
                    } else {
                      setSelectedKeyPoints(new Set(keyPointSuggestions));
                    }
                  }}
                >
                  {selectedKeyPoints.size === keyPointSuggestions.length ? "Deselect all" : "Select all"}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {keyPointSuggestions.map((point, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => toggleKeyPoint(point)}
                    className={`flex items-start gap-2 text-left text-xs rounded-md px-2.5 py-2 border transition-colors ${
                      selectedKeyPoints.has(point)
                        ? "bg-primary/10 border-primary/40 text-foreground"
                        : "bg-transparent border-border text-muted-foreground"
                    }`}
                    data-testid={`button-key-point-${i}`}
                  >
                    {selectedKeyPoints.has(point)
                      ? <CheckSquare className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-primary" />
                      : <Square className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    }
                    {point}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Premium animation options for presentations */}
          {selectedType === "presentation" && (
            <div className={`flex flex-wrap items-center gap-3 p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg ${!isPremium ? 'opacity-60' : ''}`}>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="text-xs font-semibold bg-amber-500 text-white px-2 py-0.5 rounded-full flex items-center gap-1">
                  {!isPremium && <Lock className="w-3 h-3" />}
                  <Crown className="w-3 h-3" />
                  {t('home.premium')}
                </span>
                <span className="text-sm text-muted-foreground">{t('home.animationOptions')}</span>
                {!isPremium && (
                  <a href="/pricing" className="text-xs text-primary hover:underline ml-2">{t('home.upgrade')}</a>
                )}
              </div>
              
              <FormField
                control={form.control}
                name="presentationTransition"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.transition')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={isPremium ? field.value : "none"} disabled={!isPremium}>
                      <FormControl>
                        <SelectTrigger className="w-[100px]" data-testid="select-presentation-transition">
                          <SelectValue placeholder={t('home.transition')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {presentationTransitions.map((tr) => (
                          <SelectItem key={tr.value} value={tr.value}>
                            {t(tr.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="presentationTransitionDelay"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.delay')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={isPremium ? field.value : "0"} disabled={!isPremium}>
                      <FormControl>
                        <SelectTrigger className="w-[70px]" data-testid="select-presentation-delay">
                          <SelectValue placeholder={t('home.delay')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="0">0s</SelectItem>
                        <SelectItem value="0.5">0.5s</SelectItem>
                        <SelectItem value="1">1s</SelectItem>
                        <SelectItem value="2">2s</SelectItem>
                        <SelectItem value="3">3s</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="presentationTapToReveal"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormControl>
                      <label className={`flex items-center gap-2 ${isPremium ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                        <input
                          type="checkbox"
                          checked={isPremium ? (field.value || false) : false}
                          onChange={field.onChange}
                          disabled={!isPremium}
                          className="w-4 h-4 rounded border-muted-foreground"
                          data-testid="checkbox-tap-to-reveal"
                        />
                        <span className="text-sm text-muted-foreground">{t('home.tapToReveal')}</span>
                      </label>
                    </FormControl>
                  </FormItem>
                )}
              />
            </div>
          )}

          {/* Reference image upload for presentations */}
          {selectedType === "presentation" && (
            <div className="pt-2">
              <p className="text-sm text-muted-foreground mb-2">
                <ImageIcon className="h-4 w-4 inline mr-1" />
                {t('home.referencePhotoHint')}
              </p>
              <div className="flex items-start gap-3">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                  data-testid="input-reference-image"
                />
                {imagePreview ? (
                  <div className="relative inline-block">
                    <img 
                      src={imagePreview} 
                      alt="Reference" 
                      className="w-24 h-24 object-cover rounded-lg border"
                      data-testid="img-reference-preview"
                    />
                    <button
                      type="button"
                      className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full p-1"
                      onClick={clearImage}
                      data-testid="button-clear-image"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="button-upload-reference"
                  >
                    <Upload className="h-4 w-4 mr-2" />
                    {t('home.uploadPhoto')}
                  </Button>
                )}
                {imagePreview && (
                  <p className="text-xs text-muted-foreground">
                    {t('home.referencePhotoAnalysis')}
                  </p>
                )}
              </div>
            </div>
          )}

          {selectedType === "storyboard" && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <FormField
                control={form.control}
                name="videoLength"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.length')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[90px]" data-testid="select-video-length">
                          <SelectValue placeholder={t('home.length')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {videoLengths.map((len) => (
                          <SelectItem key={len.value} value={len.value}>
                            {len.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="videoStyle"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.style')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[110px]" data-testid="select-video-style">
                          <SelectValue placeholder={t('home.style')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {videoStyles.map((style) => (
                          <SelectItem key={style.value} value={style.value}>
                            {t(style.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="videoQuality"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.quality')}:</FormLabel>
                    <Select 
                      onValueChange={(val) => {
                        const option = videoQualities.find(q => q.value === val);
                        if (!isPremium && option?.premium) return;
                        field.onChange(val);
                      }} 
                      value={!isPremium && videoQualities.find(q => q.value === field.value)?.premium ? "2d" : field.value}
                    >
                      <FormControl>
                        <SelectTrigger className="w-[100px]" data-testid="select-video-quality">
                          <SelectValue placeholder={t('home.quality')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {videoQualities.map((qual) => (
                          <SelectItem 
                            key={qual.value} 
                            value={qual.value}
                            disabled={qual.premium && !isPremium}
                          >
                            {qual.label} {qual.premium && !isPremium && <Lock className="w-3 h-3 inline ml-1" />}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="videoLanguage"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.audioSubtitles')}:</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-[150px]" data-testid="select-video-language">
                          <SelectValue placeholder={t('home.audioSubtitles')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {videoLanguages.map((lang) => (
                          <SelectItem key={lang.value} value={lang.value}>
                            {lang.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
            </div>
          )}

          {selectedType === "worksheet" && (
            <div className="space-y-2">
              {/* Worksheet type selector */}
              <FormField
                control={form.control}
                name="worksheetType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Worksheet Type</FormLabel>
                    <div className="flex flex-wrap gap-1.5 mt-1" data-testid="worksheet-type-selector">
                      {worksheetTypes.map((wt) => (
                        <button
                          key={wt.value}
                          type="button"
                          onClick={() => field.onChange(wt.value)}
                          data-testid={`btn-worksheet-type-${wt.value}`}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                            field.value === wt.value
                              ? "bg-primary text-primary-foreground border-primary shadow-sm"
                              : "bg-muted/50 text-muted-foreground border-border hover:border-primary/50 hover:text-foreground"
                          }`}
                        >
                          <span>{wt.emoji}</span>
                          <span>{wt.label}</span>
                        </button>
                      ))}
                    </div>
                  </FormItem>
                )}
              />
              {/* Free-tier image reminder */}
              {!isPremium && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm" data-testid="banner-worksheet-images">
                  <Crown className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
                  <p className="text-amber-800 dark:text-amber-200">
                    <strong>Free tier:</strong> Worksheets are text-only.{" "}
                    <a href="/pricing" className="underline font-medium">Upgrade to Premium</a>{" "}
                    to add real AI illustrations to each section.
                  </p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 p-3 bg-muted/50 rounded-lg">
                <FormField
                  control={form.control}
                  name="worksheetColorMode"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2">
                      <FormLabel className="text-sm text-muted-foreground whitespace-nowrap mb-0">{t('home.colorMode')}:</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger className="w-[140px]" data-testid="select-worksheet-color">
                            <SelectValue placeholder={t('home.colorMode')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {worksheetColorModes.map((mode) => (
                            <SelectItem key={mode.value} value={mode.value}>
                              {t(mode.key)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
                {/* Include Images toggle — paid only */}
                <FormField
                  control={form.control}
                  name="worksheetIncludeImages"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 mb-0">
                      <button
                        type="button"
                        disabled={!isPremium}
                        onClick={() => isPremium && field.onChange(!field.value)}
                        data-testid="toggle-worksheet-images"
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${
                          field.value && isPremium
                            ? "bg-primary"
                            : "bg-muted-foreground/30"
                        } ${!isPremium ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                      >
                        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${field.value && isPremium ? "translate-x-4" : "translate-x-0.5"}`} />
                      </button>
                      <FormLabel className="text-sm whitespace-nowrap mb-0 flex items-center gap-1 cursor-default">
                        {isPremium ? (
                          <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : (
                          <Crown className="h-3.5 w-3.5 text-yellow-500" />
                        )}
                        Include Images
                        {!isPremium && <span className="text-[10px] text-yellow-600 dark:text-yellow-400 font-medium">(Premium)</span>}
                      </FormLabel>
                    </FormItem>
                  )}
                />
                <p className="text-xs text-muted-foreground w-full">
                  {t('home.worksheetColorHint')}
                </p>
              </div>
            </div>
          )}

          {selectedType === "mindmap" ? (
            <div className="space-y-3 p-3 bg-muted/30 rounded-lg border border-border/50">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Mind Map Topic</p>
              <div className="space-y-2">
                <div>
                  <label className="text-sm font-medium mb-1 block">Central Topic <span className="text-destructive">*</span></label>
                  <input
                    type="text"
                    value={mindmapCentralTopic}
                    onChange={(e) => setMindmapCentralTopic(e.target.value)}
                    placeholder="e.g. The Water Cycle, Fractions, Ancient Egypt, Transport"
                    className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    data-testid="input-mindmap-central-topic"
                  />
                  <p className="text-xs text-muted-foreground mt-1">The main concept that goes in the centre of the map</p>
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">Main Branches <span className="text-muted-foreground font-normal">(optional)</span></label>
                  <input
                    type="text"
                    value={mindmapBranches}
                    onChange={(e) => setMindmapBranches(e.target.value)}
                    placeholder="e.g. Evaporation, Condensation, Precipitation, Collection"
                    className="w-full px-3 py-2 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    data-testid="input-mindmap-branches"
                  />
                  <p className="text-xs text-muted-foreground mt-1">Separate branches with commas — leave blank for AI to decide</p>
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">Key Points or Notes <span className="text-muted-foreground font-normal">(optional)</span></label>
                  <Textarea
                    value={mindmapKeyPoints}
                    onChange={(e) => setMindmapKeyPoints(e.target.value)}
                    placeholder="Any specific facts, sub-topics, vocabulary, or details you want included..."
                    className="min-h-[70px] text-sm resize-none"
                    data-testid="input-mindmap-key-points"
                  />
                </div>
              </div>
            </div>
          ) : (
            <FormField
              control={form.control}
              name="prompt"
              render={({ field }) => (
                <FormItem>
                  <div className="relative">
                    <FormControl>
                      <Textarea
                        placeholder={isListening ? t('home.listening') : t(`home.placeholder${selectedType.charAt(0).toUpperCase() + selectedType.slice(1)}` as any)}
                        className="min-h-[100px] text-base resize-none pr-12"
                        onKeyDown={handleKeyDown}
                        data-testid="input-prompt"
                        {...field}
                        value={isListening && interimTranscript ? `${field.value} ${interimTranscript}` : field.value}
                      />
                    </FormControl>
                    {speechSupported && (
                      <Button
                        type="button"
                        variant={isListening ? "destructive" : "outline"}
                        size="icon"
                        className="absolute right-2 top-2"
                        onClick={isListening ? stopListening : startListening}
                        disabled={isGenerating}
                        data-testid="button-voice-record"
                      >
                        {isListening ? (
                          <Square className="h-4 w-4" />
                        ) : (
                          <Mic className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                  </div>
                  {isListening && (
                    <p className="text-sm text-primary animate-pulse flex items-center gap-2 mt-2" data-testid="text-recording-status">
                      <span className="w-2 h-2 bg-destructive rounded-full animate-pulse" />
                      {t('home.recording')}
                    </p>
                  )}
                  {speechError && (
                    <p className="text-sm text-destructive mt-2" data-testid="text-speech-error">{speechError}</p>
                  )}
                </FormItem>
              )}
            />
          )}

          <div className="flex items-center justify-between gap-4 flex-wrap">
            <p className="text-xs text-muted-foreground hidden sm:block">
              {t('home.pressToGenerate')} <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">⌘</kbd> + <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">Enter</kbd> {t('home.toGenerate')}
            </p>
            <Button
              type="submit"
              disabled={isGenerating || isReadingImage || pendingSlots.length > 0 || pdf.blocked || !!referenceError || (selectedType === "mindmap" ? !mindmapCentralTopic.trim() : !form.watch("prompt").trim())}
              className="gap-2 ml-auto"
              data-testid="button-generate"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('home.creating')}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  {t('home.createContent')}
                </>
              )}
            </Button>
          </div>
        </form>
      </Form>
    </Card>
  );
}
