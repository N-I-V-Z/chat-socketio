import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  clearAccessToken,
  refreshAccessToken,
} from "../../../shared/api/client";
import { queryKeys } from "../../../shared/api/queryKeys";
import { logout } from "../../auth/store/actions/authAction";
import { syncCachedConversations } from "./syncCachedConversations";

function useChatSocketConnection({
  socket,
  currentUserId,
  queryClient,
  toast,
}) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [isConnected, setIsConnected] = useState(socket.connected);

  useEffect(() => {
    let active = true;
    let hadConnection = Boolean(socket.connected);
    let syncController = null;
    const handleConnect = () => {
      setIsConnected(true);
      queryClient.invalidateQueries({
        queryKey: queryKeys.unreadSummary(currentUserId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.chatUsers(currentUserId),
      });
      if (hadConnection) {
        syncController?.abort();
        const controller = new AbortController();
        syncController = controller;
        void syncCachedConversations(queryClient, controller.signal)
          .then(({ failed }) => {
            if (active && !controller.signal.aborted && failed) {
              toast(
                "Không thể lấy bù đầy đủ tin nhắn. Vui lòng tải lại trang.",
                "error",
              );
            }
          })
          .catch(() => {
            if (active && !controller.signal.aborted) {
              toast(
                "Không thể lấy bù đầy đủ tin nhắn. Vui lòng tải lại trang.",
                "error",
              );
            }
          })
          .finally(() => {
            if (syncController === controller) syncController = null;
          });
      }
      hadConnection = true;
    };
    const handleExpiredConnection = async () => {
      try {
        await refreshAccessToken();
        if (active) socket.connect();
      } catch (error) {
        if (!active) return;
        if (error.response?.status === 401) {
          syncController?.abort();
          clearAccessToken();
          queryClient.clear();
          dispatch(logout());
          navigate("/", { replace: true });
          return;
        }
        toast("Không thể gia hạn phiên đăng nhập. Vui lòng thử lại.", "error");
      }
    };
    const handleConnectError = (error) => {
      setIsConnected(false);
      if (error.data?.code === "ACCESS_TOKEN_EXPIRED") {
        handleExpiredConnection();
      }
    };
    const handleDisconnect = (reason) => {
      syncController?.abort();
      setIsConnected(false);
      if (reason === "io server disconnect") {
        handleExpiredConnection();
      }
    };

    socket.on("connect", handleConnect);
    socket.on("connect_error", handleConnectError);
    socket.on("disconnect", handleDisconnect);
    socket.connect();

    return () => {
      active = false;
      syncController?.abort();
      socket.off("connect", handleConnect);
      socket.off("connect_error", handleConnectError);
      socket.off("disconnect", handleDisconnect);
      socket.disconnect();
    };
  }, [currentUserId, dispatch, navigate, queryClient, socket, toast]);

  return isConnected;
}

export default useChatSocketConnection;
