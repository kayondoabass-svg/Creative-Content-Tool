import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CatalogAccess } from "@shared/managed-flashcards";
import { canEnterLibraryManagement, catalogRequest } from "@/lib/managed-catalog";
import { useAuth } from "./use-auth";

export function useLibraryAccess() {
  const { user, isLoading: authLoading } = useAuth();
  const client = useQueryClient();
  const queryKey = ["/api/catalog/access", user?.id ?? null] as const;
  const query = useQuery<CatalogAccess>({
    queryKey,
    queryFn: ({ signal }) => catalogRequest<CatalogAccess>("/api/catalog/access", { signal }),
    enabled: !!user?.id,
    staleTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  // An account switch must never reuse the previous user's grants.
  const access = user?.id && !query.isError ? query.data ?? null : null;
  return {
    access,
    canManage: canEnterLibraryManagement(access),
    isLoading: authLoading || (!!user?.id && query.isPending),
    error: query.error,
    refreshAccess: query.refetch,
    setAccess: (value: CatalogAccess) => client.setQueryData(queryKey, value),
  };
}
