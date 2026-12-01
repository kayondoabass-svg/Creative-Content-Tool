import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { expenseProviderLabels, ownerReportRefreshOptions } from "@/lib/owner-reporting";
import { useAuth } from "@/hooks/use-auth";
import { Link } from "wouter";
import { 
  ArrowLeft, 
  Plus, 
  Trash2, 
  DollarSign, 
  TrendingUp, 
  Calendar,
  Bot,
  Mail,
  Cloud,
  Globe,
  CreditCard,
  MoreHorizontal,
  Edit2,
  Loader2,
  ShieldCheck,
  X,
  AlertTriangle,
  Download,
  FileSearch
} from "lucide-react";
import { SiTiktok, SiFacebook, SiGoogle, SiCloudflare } from "react-icons/si";
import { GeneratedContentDisplay } from "@/components/generated-content-display";
import {OwnerSpending, ExpenseCost} from "@/components/owner-spending";
import {localMonthRange, monthRange, expensePeriod, formatExpenseDate} from "@shared/expense-period";
import type { ContentType } from "@shared/schema";
import { REVIEW_TYPES, type FounderReview, type ReviewAvailability, type ReviewType } from "@shared/founder-review";

interface Expense {
  id: number;
  category: string;
  description: string;
  amount: number;
  currency: string;
  date: string;
  isAutomatic: boolean;
  metadata: string | null;
  createdAt: string;
}

interface ExpenseSummary {
  byCategory: { category: string; totalAmount: number; count: number }[];
  totals: { total: number; automatic: number; manual: number };
}

type ReviewAvailabilityState = ReviewAvailability | { expenseId: number; status: "checking" | "check_failed"; message: string };
type ReviewReference = { contentId: number; userId: string; contentType: ReviewType };

function getReviewReference(expense: Expense): ReviewReference | null {
  if (!expense.isAutomatic || !["gemini", "openai"].includes(expense.category)) return null;
  if (!expense.metadata) return null;
  try {
    const metadata = JSON.parse(expense.metadata);
    if (
      !metadata ||
      typeof metadata !== "object" ||
      typeof metadata.contentId !== "number" ||
      !Number.isSafeInteger(metadata.contentId) ||
      metadata.contentId <= 0 ||
      typeof metadata.userId !== "string" ||
      !metadata.userId.trim() ||
      typeof metadata.contentType !== "string" ||
      !REVIEW_TYPES.some((type) => type === metadata.contentType)
    ) return null;
    return { contentId: metadata.contentId, userId: metadata.userId, contentType: metadata.contentType };
  } catch {
    return null;
  }
}

const categoryInfo: Record<string, { label: string; icon: any; color: string }> = {
  openai: { label: expenseProviderLabels.openai, icon: Bot, color: "bg-emerald-500" },
  gemini: { label: expenseProviderLabels.gemini, icon: Bot, color: "bg-emerald-500" },
  afroai: { label: expenseProviderLabels.afroai, icon: Mail, color: "bg-blue-600" },
  resend: { label: "Resend Emails", icon: Mail, color: "bg-blue-500" },
  replit: { label: "Replit", icon: Cloud, color: "bg-orange-500" },
  cloudflare: { label: "Cloudflare", icon: SiCloudflare, color: "bg-yellow-500" },
  amazon: { label: "Amazon/AWS", icon: Cloud, color: "bg-amber-600" },
  paddle: { label: "Paddle Fees", icon: CreditCard, color: "bg-sky-600" },
  tiktok_ads: { label: "TikTok Ads", icon: SiTiktok, color: "bg-pink-500" },
  meta_ads: { label: "Meta Ads", icon: SiFacebook, color: "bg-blue-600" },
  google_ads: { label: "Google Ads", icon: SiGoogle, color: "bg-red-500" },
  domain: { label: "Domain", icon: Globe, color: "bg-primary" },
  other: { label: "Other", icon: MoreHorizontal, color: "bg-gray-500" },
};

export default function OwnerExpenses() {
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [range,setRange] = useState(()=>localMonthRange());
  const [draftRange,setDraftRange] = useState(()=>localMonthRange());
  const [currentMonth,setCurrentMonth] = useState(true);
  const [rangeError,setRangeError] = useState("");
  const [page,setPage] = useState(1);
  const period = expensePeriod(range.from,range.to);
  const dateParams = {startDate:period.start,endDate:period.end,calendarFrom:range.from,calendarTo:range.to};
  useEffect(()=>{
    const update=()=>{if(currentMonth){const next=localMonthRange();setRange(old=>old.from===next.from?old:next);setDraftRange(old=>old.from===next.from?old:next);}};
    const timer=setInterval(update,60000);
    window.addEventListener("focus",update);
    return()=>{clearInterval(timer);window.removeEventListener("focus",update);};
  },[currentMonth]);
  useEffect(()=>{setPage(1);},[range.from,range.to]);
  
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState({
    category: "",
    description: "",
    amount: "",
    date: new Date().toISOString().split("T")[0],
  });
  const [reviewAvailability, setReviewAvailability] = useState<Record<number, ReviewAvailabilityState>>({});
  const [selectedReviewExpenseId, setSelectedReviewExpenseId] = useState<number | null>(null);
  const [founderReview, setFounderReview] = useState<FounderReview | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [diagnosticAcknowledged, setDiagnosticAcknowledged] = useState(false);
  const [diagnosticBusy, setDiagnosticBusy] = useState(false);
  const activeReviewRequestsRef = useRef<Set<AbortController>>(new Set());

  useEffect(() => () => {
    activeReviewRequestsRef.current.forEach((controller) => controller.abort());
    activeReviewRequestsRef.current.clear();
  }, []);

  const { data: expensePage, isLoading: expensesLoading, error: expensesError } = useQuery<{items:Expense[];total:number;page:number;pages:number}>({
    ...ownerReportRefreshOptions,
    queryKey: ["/api/owner/expenses",dateParams,page],
    queryFn: async()=>{const r=await fetch(`/api/owner/expenses?${new URLSearchParams({...dateParams,page:String(page)})}`,{credentials:"include"});if(!r.ok)throw new Error("Could not load expenses.");return r.json();},
    enabled: !!user?.isOwner,
  });
  const expenses=expensePage?.items;

  const { data: summary, isLoading: summaryLoading, error: summaryError } = useQuery<ExpenseSummary>({
    ...ownerReportRefreshOptions,
    queryKey: ["/api/owner/expenses/summary",dateParams],
    queryFn: async()=>{const r=await fetch(`/api/owner/expenses/summary?${new URLSearchParams(dateParams)}`,{credentials:"include"});if(!r.ok)throw new Error("Could not load expense summary.");return r.json();},
    enabled: !!user?.isOwner,
  });

  useEffect(() => {
    if (!expenses) return;
    const references = expenses.filter((expense) => getReviewReference(expense));
    if (!references.length) {
      setReviewAvailability({});
      return;
    }
    const controller = new AbortController();
    const initial: Record<number, ReviewAvailabilityState> = {};
    references.forEach((expense) => { initial[expense.id] = { expenseId: expense.id, status: "checking", message: "Checking review availability…" }; });
    setReviewAvailability(initial);
    const batches: Expense[][] = [];
    for (let i = 0; i < references.length; i += 200) batches.push(references.slice(i, i + 200));
    Promise.all(batches.map(async (batch) => {
      try {
        const response = await fetch("/api/owner/expense-generation-availability", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expenseIds: batch.map((expense) => expense.id) }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not check availability.");
        const result = await response.json() as { items?: ReviewAvailability[] };
        const returned = Array.isArray(result.items) ? result.items : [];
        const byId = new Map(returned.map((item) => [item.expenseId, item]));
        return batch.map((expense) => byId.get(expense.id) || {
          expenseId: expense.id,
          status: "check_failed" as const,
          message: "Availability check returned no result. Retry by refreshing this page.",
        });
      } catch {
        return batch.map((expense) => ({
          expenseId: expense.id,
          status: "check_failed" as const,
          message: "Availability could not be checked. Refresh to retry.",
        }));
      }
    })).then((results) => {
      if (controller.signal.aborted) return;
      const next: Record<number, ReviewAvailabilityState> = {};
      results.flat().forEach((item) => { next[item.expenseId] = item; });
      setReviewAvailability(next);
    });
    return () => controller.abort();
  }, [expenses]);

  useEffect(() => {
    if (!selectedReviewExpenseId || !user?.isOwner) return;
    const controller = new AbortController();
    activeReviewRequestsRef.current.add(controller);
    setFounderReview(null);
    setReviewError("");
    setReviewLoading(true);
    setDiagnosticAcknowledged(false);
    fetch(`/api/owner/expenses/${selectedReviewExpenseId}/generation`, {
      credentials: "include",
      signal: controller.signal,
    }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = response.status === 409
          ? "This saved generation changed or is no longer available. Close this viewer and check availability again."
          : response.status === 410
            ? "This generation has expired or was deleted."
            : body.message || body.error || "Could not open this generation.";
        throw new Error(message);
      }
      return body as FounderReview;
    }).then((review) => {
      if (!controller.signal.aborted) setFounderReview(review);
    }).catch((error) => {
      if (!controller.signal.aborted) setReviewError(error instanceof Error ? error.message : "Could not open this generation.");
    }).finally(() => {
      activeReviewRequestsRef.current.delete(controller);
      if (!controller.signal.aborted) setReviewLoading(false);
    });
    return () => {
      controller.abort();
      activeReviewRequestsRef.current.delete(controller);
    };
  }, [selectedReviewExpenseId, user?.isOwner]);

  useEffect(() => {
    if (!user?.isOwner && selectedReviewExpenseId !== null) {
      activeReviewRequestsRef.current.forEach((controller) => controller.abort());
      activeReviewRequestsRef.current.clear();
      setSelectedReviewExpenseId(null);
      setFounderReview(null);
      setReviewError("");
      setReviewLoading(false);
    }
  }, [user?.isOwner, selectedReviewExpenseId]);

  useEffect(() => {
    if (!founderReview) return;
    const remaining = new Date(founderReview.expiresAt).getTime() - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) {
      setFounderReview(null);
      setSelectedReviewExpenseId(null);
      setReviewError("");
      return;
    }
    const timeout = window.setTimeout(() => {
      activeReviewRequestsRef.current.forEach((controller) => controller.abort());
      activeReviewRequestsRef.current.clear();
      setFounderReview(null);
      setSelectedReviewExpenseId(null);
      setReviewError("");
    }, remaining);
    return () => window.clearTimeout(timeout);
  }, [founderReview]);

  const closeReview = () => {
    activeReviewRequestsRef.current.forEach((controller) => controller.abort());
    activeReviewRequestsRef.current.clear();
    setSelectedReviewExpenseId(null);
    setFounderReview(null);
    setReviewLoading(false);
    setReviewError("");
    setDiagnosticAcknowledged(false);
  };

  const hideReviewContent = (message: string) => {
    activeReviewRequestsRef.current.forEach((controller) => controller.abort());
    activeReviewRequestsRef.current.clear();
    setFounderReview(null);
    setReviewLoading(false);
    setReviewError(message);
    setDiagnosticAcknowledged(false);
  };

  const handleAuthorizeReviewExport = async (format: string) => {
    const snapshot = founderReview;
    if (!snapshot || Date.now() >= new Date(snapshot.expiresAt).getTime()) {
      hideReviewContent("This troubleshooting review has expired.");
      return false;
    }
    const controller = new AbortController();
    activeReviewRequestsRef.current.add(controller);
    try {
      const response = await fetch(`/api/owner/expenses/${snapshot.expenseId}/generation/authorize-download`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentHash: snapshot.contentHash, format }),
        signal: controller.signal,
      });
      if (controller.signal.aborted || founderReview !== snapshot) return false;
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.authorized !== true) {
        if (response.status === 409 || response.status === 410) {
          hideReviewContent(response.status === 409
            ? "The saved snapshot changed or is no longer available. Reopen the review to check again."
            : "This generation has expired or was deleted.");
        } else {
          setReviewError(result.message || result.error || "This export could not be authorized.");
        }
        return false;
      }
      return true;
    } catch {
      if (!controller.signal.aborted) setReviewError("Could not authorize this export. Try again.");
      return false;
    } finally {
      activeReviewRequestsRef.current.delete(controller);
    }
  };

  const handleWorksheetReviewExport = async (format: "pdf" | "jpeg", originalLayout: boolean) => {
    const snapshot = founderReview;
    if (!snapshot || Date.now() >= new Date(snapshot.expiresAt).getTime()) {
      hideReviewContent("This troubleshooting review has expired.");
      throw new Error("This troubleshooting review has expired.");
    }
    const controller = new AbortController();
    activeReviewRequestsRef.current.add(controller);
    try {
    const response = await fetch(`/api/owner/expenses/${snapshot.expenseId}/generation/worksheet`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentHash: snapshot.contentHash, format, originalLayout }),
      signal: controller.signal,
    });
    if (controller.signal.aborted || founderReview !== snapshot) throw new DOMException("Review closed.", "AbortError");
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      if (response.status === 409 || response.status === 410) {
        hideReviewContent(response.status === 409
          ? "The saved snapshot changed or is no longer available."
          : "This generation has expired or was deleted.");
      }
      throw new Error(result.message || result.error || "Worksheet export failed.");
    }
    return response.json();
    } finally {
      activeReviewRequestsRef.current.delete(controller);
    }
  };

  const handleDiagnosticDownload = async () => {
    if (!founderReview || !diagnosticAcknowledged) return;
    const snapshot = founderReview;
    const controller = new AbortController();
    activeReviewRequestsRef.current.add(controller);
    setDiagnosticBusy(true);
    setReviewError("");
    try {
      const response = await fetch(`/api/owner/expenses/${snapshot.expenseId}/generation/diagnostic`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentHash: snapshot.contentHash }),
        signal: controller.signal,
      });
      if (controller.signal.aborted || founderReview !== snapshot) return;
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        if (response.status === 409 || response.status === 410) {
          hideReviewContent(response.status === 409
            ? "The saved snapshot changed or is no longer available."
            : "This generation has expired or was deleted.");
        }
        throw new Error(result.message || result.error || "Diagnostic download failed.");
      }
      const blob = await response.blob();
      if (controller.signal.aborted || founderReview !== snapshot) return;
      const disposition = response.headers.get("Content-Disposition") || "";
      const fileName = disposition.match(/filename="?([^";]+)"?/i)?.[1] || `brightboard-diagnostic-${snapshot.expenseId}.json`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      if (!controller.signal.aborted) setReviewError(error instanceof Error ? error.message : "Diagnostic download failed.");
    } finally {
      activeReviewRequestsRef.current.delete(controller);
      setDiagnosticBusy(false);
    }
  };

  const addExpenseMutation = useMutation({
    mutationFn: async (data: { category: string; description: string; amount: number; date: string }) => {
      const response = await apiRequest("POST", "/api/owner/expenses", data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/owner/expenses"] });
      queryClient.invalidateQueries({ queryKey: ["/api/owner/expenses/summary"] });
      toast({ title: "Expense added successfully" });
      resetForm();
    },
    onError: (error: any) => {
      toast({ title: "Failed to add expense", description: error.message, variant: "destructive" });
    },
  });

  const updateExpenseMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<Expense> }) => {
      const response = await apiRequest("PATCH", `/api/owner/expenses/${id}`, data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/owner/expenses"] });
      queryClient.invalidateQueries({ queryKey: ["/api/owner/expenses/summary"] });
      toast({ title: "Expense updated successfully" });
      resetForm();
    },
    onError: (error: any) => {
      toast({ title: "Failed to update expense", description: error.message, variant: "destructive" });
    },
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest("DELETE", `/api/owner/expenses/${id}`, {});
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/owner/expenses"] });
      queryClient.invalidateQueries({ queryKey: ["/api/owner/expenses/summary"] });
      toast({ title: "Expense deleted successfully" });
    },
    onError: (error: any) => {
      toast({ title: "Failed to delete expense", description: error.message, variant: "destructive" });
    },
  });

  const resetForm = () => {
    setFormData({
      category: "",
      description: "",
      amount: "",
      date: new Date().toISOString().split("T")[0],
    });
    setShowAddForm(false);
    setEditingId(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = {
      category: formData.category,
      description: formData.description,
      amount: parseFloat(formData.amount),
      date: formData.date,
    };

    if (editingId) {
      updateExpenseMutation.mutate({ id: editingId, data });
    } else {
      addExpenseMutation.mutate(data);
    }
  };

  const handleEdit = (expense: Expense) => {
    setFormData({
      category: expense.category,
      description: expense.description,
      amount: (expense.amount / 100).toFixed(2),
      date: new Date(expense.date).toISOString().split("T")[0],
    });
    setEditingId(expense.id);
    setShowAddForm(true);
  };

  const formatCurrency = (cents: number) => {
    return `$${(cents / 100).toFixed(2)}`;
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user?.isOwner) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="p-8">
          <CardTitle className="text-red-500">Access Denied</CardTitle>
          <CardDescription>Only the owner can access this page.</CardDescription>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" asChild data-testid="button-back">
              <Link href="/owner-dashboard" aria-label="Back to owner dashboard">
                <ArrowLeft className="h-5 w-5" />
              </Link>
            </Button>
            <div>
              <h1 className="text-2xl font-bold">Expenses Tracker</h1>
              <p className="text-muted-foreground">Track recorded costs. Refreshes every minute while this page is visible.</p>
            </div>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-6">
        <Card>
          <CardHeader><CardTitle>Expense period</CardTitle><CardDescription>Current calendar month by default. From and To include both selected days in your local timezone.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div><Label htmlFor="expense-month">Select month</Label><Input id="expense-month" type="month" value={range.from.slice(0,7)} onChange={e=>{try{const next=monthRange(e.target.value);setRange(next);setDraftRange(next);setCurrentMonth(false);setRangeError("");}catch{setRangeError("Choose a valid month.");}}}/></div>
              <div><Label htmlFor="expense-from">From</Label><Input id="expense-from" type="date" value={draftRange.from} onChange={e=>setDraftRange({...draftRange,from:e.target.value})}/></div>
              <div><Label htmlFor="expense-to">To</Label><Input id="expense-to" type="date" value={draftRange.to} onChange={e=>setDraftRange({...draftRange,to:e.target.value})}/></div>
              <Button onClick={()=>{try{expensePeriod(draftRange.from,draftRange.to);setRange(draftRange);setCurrentMonth(false);setRangeError("");}catch(e){setRangeError((e as Error).message);}}}>Apply dates</Button>
              <Button variant="outline" onClick={()=>{const next=localMonthRange();setRange(next);setDraftRange(next);setCurrentMonth(true);setRangeError("");}}>This month</Button>
            </div>
            <p className="text-sm text-muted-foreground">{range.from} to {range.to}{currentMonth?" · follows the current month automatically":""} · 20 expense entries per page</p>
            {rangeError&&<p role="alert" className="text-destructive">{rangeError}</p>}
          </CardContent>
        </Card>
        <OwnerSpending start={period.start} end={period.end}/>
        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Manual + legacy recorded amounts</CardTitle>
              <DollarSign className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold" data-testid="text-total-expenses">
                {summaryError ? "Unavailable" : summaryLoading ? "..." : formatCurrency(summary?.totals.total || 0)}
              </div>
              <p className="text-xs text-muted-foreground">Selected period only; excludes the separate usage ledger and imported billing.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Legacy automatic estimates</CardTitle>
              <Bot className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-emerald-600" data-testid="text-auto-expenses">
                {summaryError ? "Unavailable" : summaryLoading ? "..." : formatCurrency(summary?.totals.automatic || 0)}
              </div>
              <p className="text-xs text-muted-foreground">Recorded API costs and email activity</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Manual Entries</CardTitle>
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-blue-600" data-testid="text-manual-expenses">
                {summaryError ? "Unavailable" : summaryLoading ? "..." : formatCurrency(summary?.totals.manual || 0)}
              </div>
              <p className="text-xs text-muted-foreground">Ads, subscriptions, etc.</p>
            </CardContent>
          </Card>
        </div>

        {/* Category Breakdown */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Expenses by Category
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
              {summary?.byCategory.map((cat) => {
                const info = categoryInfo[cat.category] || categoryInfo.other;
                const IconComponent = info.icon;
                return (
                  <div 
                    key={cat.category} 
                    className="p-3 rounded-lg border bg-card hover-elevate"
                    data-testid={`card-category-${cat.category}`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <div className={`p-1.5 rounded ${info.color}`}>
                          <IconComponent className={`h-3 w-3 ${info.color === "bg-primary" ? "text-primary-foreground" : "text-white"}`} />
                      </div>
                      <span className="text-xs font-medium truncate">{info.label}</span>
                    </div>
                    <div className="text-lg font-bold">{formatCurrency(cat.totalAmount)}</div>
                    <div className="text-xs text-muted-foreground">{cat.count} entries</div>
                  </div>
                );
              })}
              {summaryError && <p role="alert">Category totals unavailable.</p>}
              {(!summary?.byCategory || summary.byCategory.length === 0) && !summaryLoading && !summaryError && (
                <div className="col-span-full text-center py-8 text-muted-foreground">
                  No expenses recorded yet
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Add Expense Button & Form */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Expense Entries</CardTitle>
              <Button 
                onClick={() => setShowAddForm(!showAddForm)} 
                size="sm"
                data-testid="button-add-expense"
              >
                <Plus className="h-4 w-4 mr-1" />
                Add Expense
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {showAddForm && (
              <form onSubmit={handleSubmit} className="mb-6 p-4 border rounded-lg bg-muted/30">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <Label htmlFor="category">Category</Label>
                    <Select 
                      value={formData.category} 
                      onValueChange={(v) => setFormData(prev => ({ ...prev, category: v }))}
                    >
                      <SelectTrigger data-testid="select-category">
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(categoryInfo).map(([key, info]) => (
                          <SelectItem key={key} value={key}>
                            <div className="flex items-center gap-2">
                              <info.icon className="h-3 w-3" />
                              {info.label}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="description">Description</Label>
                    <Input
                      id="description"
                      value={formData.description}
                      onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                      placeholder="e.g., January TikTok campaign"
                      data-testid="input-description"
                    />
                  </div>

                  <div>
                    <Label htmlFor="amount">Amount (USD)</Label>
                    <Input
                      id="amount"
                      type="number"
                      step="0.01"
                      min="0"
                      value={formData.amount}
                      onChange={(e) => setFormData(prev => ({ ...prev, amount: e.target.value }))}
                      placeholder="0.00"
                      data-testid="input-amount"
                    />
                  </div>

                  <div>
                    <Label htmlFor="date">Date</Label>
                    <Input
                      id="date"
                      type="date"
                      value={formData.date}
                      onChange={(e) => setFormData(prev => ({ ...prev, date: e.target.value }))}
                      data-testid="input-date"
                    />
                  </div>
                </div>

                <div className="flex gap-2 mt-4">
                  <Button 
                    type="submit" 
                    disabled={addExpenseMutation.isPending || updateExpenseMutation.isPending}
                    data-testid="button-submit-expense"
                  >
                    {(addExpenseMutation.isPending || updateExpenseMutation.isPending) && (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    )}
                    {editingId ? "Update" : "Add"} Expense
                  </Button>
                  <Button type="button" variant="outline" onClick={resetForm} data-testid="button-cancel">
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {/* Expenses List */}
            <div className="space-y-2">
              {expensesError ? <p role="alert" className="text-destructive">Could not load expenses. Please retry.</p> : expensesLoading ? (
                <div className="text-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                </div>
              ) : expenses && expenses.length > 0 ? (
                expenses.map((expense) => {
                  const info = categoryInfo[expense.category] || categoryInfo.other;
                  const IconComponent = info.icon;
                  const reviewReference = getReviewReference(expense);
                  const availability = reviewAvailability[expense.id];
                  const canOpenReview = availability?.status === "available";
                  return (
                    <div 
                      key={expense.id} 
                      className="flex flex-col items-stretch gap-3 p-3 border rounded-lg hover-elevate sm:flex-row sm:items-center sm:justify-between"
                      data-testid={`expense-row-${expense.id}`}
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className={`shrink-0 p-2 rounded ${info.color}`}>
                          <IconComponent className={`h-4 w-4 ${info.color === "bg-primary" ? "text-primary-foreground" : "text-white"}`} />
                        </div>
                        <div className="min-w-0">
                          <div className="break-words font-medium">{expense.description}</div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Calendar className="h-3 w-3" />
                            {formatExpenseDate(expense.date,expense.isAutomatic)}
                            {expense.isAutomatic && (
                              <Badge variant="secondary" className="text-xs">Auto</Badge>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 sm:justify-end">
                        <ExpenseCost expense={expense} fallback={formatCurrency(expense.amount)} start={period.start} end={period.end}/>
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {reviewReference && (
                            <div className="flex flex-col items-end">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setSelectedReviewExpenseId(expense.id)}
                                disabled={!canOpenReview}
                                title={availability?.message || "Check generation availability"}
                                data-testid={`button-review-generation-${expense.id}`}
                              >
                                <ShieldCheck className="mr-1.5 h-4 w-4" />
                                {availability?.status === "checking" || !availability ? "Checking review…" : `View ${reviewReference.contentType}`}
                              </Button>
                              {availability && availability.status !== "available" && availability.status !== "checking" && (
                                <span className="mt-1 max-w-48 text-right text-xs text-muted-foreground" role="status" data-testid={`review-availability-${expense.id}`}>
                                  {availability.message}
                                </span>
                              )}
                            </div>
                          )}
                          <Button 
                            variant="ghost" 
                            size="icon"
                            onClick={() => handleEdit(expense)}
                            aria-label={`Edit expense ${expense.description}`}
                            data-testid={`button-edit-${expense.id}`}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon"
                            onClick={() => deleteExpenseMutation.mutate(expense.id)}
                            disabled={deleteExpenseMutation.isPending}
                            aria-label={`Delete expense ${expense.description}`}
                            data-testid={`button-delete-${expense.id}`}
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <DollarSign className="h-12 w-12 mx-auto mb-2 opacity-20" />
                  <p>No expenses in this date range</p>
                  <p className="text-sm">Click "Add Expense" to track your costs</p>
                </div>
              )}
            </div>
            {expensePage&&<div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">{expensePage.total} entries · Page {expensePage.page} of {expensePage.pages}</p>
              <div className="flex gap-2"><Button variant="outline" disabled={expensesLoading||expensePage.page<=1} onClick={()=>setPage(expensePage.page-1)}>Previous</Button><Button variant="outline" disabled={expensesLoading||expensePage.page>=expensePage.pages} onClick={()=>setPage(expensePage.page+1)}>Next</Button></div>
            </div>}
          </CardContent>
        </Card>

        {/* Help Card */}
        <Card className="bg-muted/30">
          <CardContent className="pt-6">
            <h3 className="font-semibold mb-2">Cost Tracking Tips</h3>
            <ul className="text-sm text-muted-foreground space-y-1">
              <li>• <strong>Google Gemini & AfroAI</strong>: Recorded generation costs and BrightBoard-sent email activity. Historical OpenAI and Resend entries keep their original categories.</li>
              <li>• <strong>Signup confirmation</strong>: Emails sent directly by AfroAI Auth do not automatically create a BrightBoard expense entry. A missing entry does not mean a missing account.</li>
              <li>• <strong>Recorded amounts</strong>: Zero-value email entries record activity, not a confirmed provider charge. Reconcile costs against your provider invoices.</li>
              <li>• <strong>Replit</strong>: Add your monthly subscription cost (Core/Pro plan)</li>
              <li>• <strong>Cloudflare</strong>: Usually free for basic DNS, add if using paid features</li>
              <li>• <strong>Payment fees</strong>: Use the actual provider statement. Historical Paddle records remain unchanged; do not assume its fee schedule applies to PesaPal.</li>
              <li>• <strong>Ad Spend</strong>: Track your TikTok, Meta (Facebook/Instagram), and Google ad campaigns</li>
            </ul>
          </CardContent>
        </Card>
      </main>
      {selectedReviewExpenseId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/55 p-2 sm:p-5" data-testid="founder-review-dialog">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="founder-review-dialog-title"
            className="flex max-h-[96dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border bg-background shadow-xl"
          >
            <header className="flex items-start justify-between gap-4 border-b p-4 sm:p-5">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
                  <ShieldCheck className="h-4 w-4" /> Founder-only troubleshooting
                </p>
                <h2 id="founder-review-dialog-title" className="mt-1 truncate text-xl font-semibold">
                  {founderReview?.title || "Generation review"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">Private, temporary view of one saved generation. No content is added to query or browser storage.</p>
              </div>
              <Button variant="ghost" size="icon" onClick={closeReview} aria-label="Close troubleshooting viewer" data-testid="button-close-founder-review">
                <X className="h-5 w-5" />
              </Button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
              {reviewLoading && (
                <div className="space-y-3" aria-label="Loading saved generation">
                  <div className="h-5 w-2/5 animate-pulse rounded bg-muted" />
                  <div className="h-24 animate-pulse rounded bg-muted" />
                  <div className="h-64 animate-pulse rounded bg-muted" />
                </div>
              )}
              {reviewError && <div className="mb-4 rounded-lg border border-destructive/50 bg-destructive/5 p-4 text-sm" role="alert" data-testid="founder-review-error">{reviewError}</div>}
              {founderReview && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border p-3"><span className="text-xs text-muted-foreground">Saved type</span><p className="mt-1 font-medium capitalize">{founderReview.type}</p></div>
                    <div className="rounded-lg border p-3"><span className="text-xs text-muted-foreground">Created</span><p className="mt-1 font-medium">{new Date(founderReview.createdAt).toLocaleString()}</p></div>
                    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3"><span className="text-xs text-muted-foreground">Review closes</span><p className="mt-1 font-medium">{new Date(founderReview.expiresAt).toLocaleString()}</p></div>
                  </div>
                  {founderReview.warnings?.length > 0 && (
                    <aside className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-4" data-testid="founder-review-warnings">
                      <h3 className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> Recorded warnings</h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{founderReview.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
                    </aside>
                  )}
                  <details className="rounded-lg border" open>
                    <summary className="cursor-pointer px-4 py-3 font-semibold">Recorded request and options</summary>
                    <div className="space-y-4 border-t p-4">
                      <div>
                        <h3 className="mb-1 text-sm font-semibold">Saved prompt</h3>
                        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/60 p-3 text-sm font-sans">{founderReview.prompt}</pre>
                      </div>
                      <div>
                        <h3 className="mb-1 text-sm font-semibold">Recorded options</h3>
                        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/60 p-3 text-xs">{JSON.stringify(founderReview.recordedOptions, null, 2)}</pre>
                      </div>
                    </div>
                  </details>
                  <section className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-4" aria-labelledby="diagnostic-warning-title">
                    <h3 id="diagnostic-warning-title" className="flex items-center gap-2 font-semibold"><FileSearch className="h-4 w-4" /> Diagnostic download</h3>
                    <p className="mt-2 text-sm">
                      This structured file excludes account IDs, authentication material, and logo sources, but it is not guaranteed to remove all personal information. Inspect it locally and redact sensitive or learner information before sharing it with any external service. BrightBoard does not upload it automatically.
                    </p>
                    <label className="mt-3 flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={diagnosticAcknowledged}
                        onChange={(event) => setDiagnosticAcknowledged(event.target.checked)}
                        className="mt-1 h-4 w-4 accent-primary"
                        data-testid="checkbox-diagnostic-warning"
                      />
                      <span>I understand this diagnostic file may still contain personal information and must be inspected before external sharing.</span>
                    </label>
                    <Button className="mt-3" variant="outline" onClick={handleDiagnosticDownload} disabled={!diagnosticAcknowledged || diagnosticBusy} data-testid="button-download-diagnostic">
                      {diagnosticBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                      Download diagnostic JSON
                    </Button>
                  </section>
                  <GeneratedContentDisplay
                    type={founderReview.type as ContentType}
                    content={founderReview.content}
                    isLoading={false}
                    founderReview={{
                      authorize: handleAuthorizeReviewExport,
                      worksheetExport: handleWorksheetReviewExport,
                      expiresAt: founderReview.expiresAt,
                    }}
                  />
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
