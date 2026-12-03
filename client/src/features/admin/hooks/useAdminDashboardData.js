import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getAdminStats,
  getAuditLogUpdates,
  getAuditLogs,
  listAdminUsers,
} from "../api";
import { toAuditItem } from "../viewModel";
import { queryKeys } from "../../../shared/api/queryKeys";

const PAGE_SIZE = 25;

function useAdminDashboardData(activeTab) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [eventType, setEventType] = useState("");
  const auditViewRecordedRef = useRef(false);
  const latestEventIdRef = useRef(0);

  const statsQuery = useQuery({
    queryKey: queryKeys.adminStats,
    queryFn: getAdminStats,
    staleTime: 30_000,
  });
  const usersQuery = useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: listAdminUsers,
    enabled: activeTab === "users",
    staleTime: 5_000,
  });
  const logsQuery = useQuery({
    queryKey: queryKeys.adminLogs(page, PAGE_SIZE, eventType),
    queryFn: () => {
      const recordView = !auditViewRecordedRef.current;
      auditViewRecordedRef.current = true;
      return getAuditLogs(page, PAGE_SIZE, eventType, recordView);
    },
    enabled: activeTab === "logs",
  });
  const updatesQuery = useQuery({
    queryKey: queryKeys.adminLogUpdates,
    queryFn: () => getAuditLogUpdates(latestEventIdRef.current),
    enabled:
      activeTab === "logs" &&
      page === 1 &&
      !logsQuery.isPending &&
      !logsQuery.isError,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
  });

  const users = usersQuery.data || [];
  const logs = logsQuery.data || { items: [], total: 0 };
  const auditItems = useMemo(() => logs.items.map(toAuditItem), [logs.items]);
  const maxLoadedEventId = logs.items.reduce(
    (max, log) => Math.max(max, Number(log.eventId) || 0),
    0,
  );
  latestEventIdRef.current = Math.max(
    latestEventIdRef.current,
    maxLoadedEventId,
  );

  useEffect(() => {
    const incoming = updatesQuery.data?.items || [];
    if (incoming.length === 0) return;

    latestEventIdRef.current = Math.max(
      latestEventIdRef.current,
      ...incoming.map((log) => Number(log.eventId) || 0),
    );
    const matchingItems = eventType
      ? incoming.filter((log) => log.eventType === eventType)
      : incoming;
    if (matchingItems.length === 0) return;

    queryClient.setQueryData(
      queryKeys.adminLogs(page, PAGE_SIZE, eventType),
      (current) => {
        if (!current) return current;
        const existingIds = new Set(
          current.items.map((log) => String(log.eventId)),
        );
        const addedItems = matchingItems.filter(
          (log) => !existingIds.has(String(log.eventId)),
        );
        if (addedItems.length === 0) return current;
        const items = [...addedItems, ...current.items].sort(
          (first, second) =>
            new Date(second.occurredAt).getTime() -
              new Date(first.occurredAt).getTime() ||
            Number(second.eventId) - Number(first.eventId),
        );
        return {
          ...current,
          items: items.slice(0, PAGE_SIZE),
          total: current.total + addedItems.length,
        };
      },
    );
  }, [eventType, page, queryClient, updatesQuery.data]);

  const pageCount = Math.max(1, Math.ceil(logs.total / PAGE_SIZE));
  const statsAreValid = [
    statsQuery.data?.totalUsers,
    statsQuery.data?.onlineUsers,
    statsQuery.data?.eventsLast24h,
  ].every((value) => Number.isSafeInteger(value) && value >= 0);

  return {
    auditItems,
    eventType,
    logs,
    logsQuery,
    page,
    pageCount,
    setEventType,
    setPage,
    statsAreValid,
    statsQuery,
    updatesQuery,
    users,
    usersQuery,
  };
}

export default useAdminDashboardData;
