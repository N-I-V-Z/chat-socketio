import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import api from "../../shared/api/client";
import rootReducer from "../auth/store/reduces/rootReducer";
import AdminDashboard from "./AdminDashboard";

function installMatchMediaMock() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
    }),
  });
}

jest.mock("../../shared/api/client", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

let queryClient;

function renderDashboard() {
  installMatchMediaMock();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: {
      auth: {
        isLoggedIn: true,
        user: { userId: 7, userName: "nivz", role: "admin" },
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <MemoryRouter>
          <AdminDashboard />
        </MemoryRouter>
      </Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data:
          path === "/api/v1/admin/users"
            ? [
                {
                  userId: 9,
                  userName: "member",
                  role: "user",
                  isOnline: true,
                },
              ]
            : path === "/api/v1/admin/stats"
              ? {
                  totalUsers: 1,
                  onlineUsers: 1,
                  eventsLast24h: 4,
                }
              : path === "/api/v1/admin/logs/updates"
                ? { items: [] }
                : {
                    items: [
                      {
                        eventId: 1,
                        eventType: "message.sent",
                        actorUserId: 7,
                        targetUserId: 9,
                        occurredAt: "2026-01-30T12:00:00.000Z",
                      },
                    ],
                    total: 1,
                  },
      },
    }),
  );
});

afterEach(() => {
  queryClient?.clear();
  jest.clearAllMocks();
});

test("admin can view users and metadata-only audit events", async () => {
  renderDashboard();

  expect(await screen.findAllByText("member")).toHaveLength(2);
  expect(screen.getAllByText("Đang online")).toHaveLength(2);
  expect(
    screen.getByRole("list", { name: "Tài khoản người dùng" }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Audit log" }));

  const auditList = await screen.findByRole("list", {
    name: "Lịch sử audit",
  });
  expect(
    within(auditList).getByRole("heading", {
      name: "Gửi tin nhắn (chỉ metadata)",
    }),
  ).toBeInTheDocument();
  expect(
    within(screen.getByRole("table")).getByRole("row", {
      name: /Gửi tin nhắn \(chỉ metadata\)/,
    }),
  ).toBeInTheDocument();
  await waitFor(() => {
    expect(api.get).toHaveBeenCalledWith(
      "/api/v1/admin/logs",
      expect.objectContaining({
        params: expect.objectContaining({ page: 1, pageSize: 25 }),
      }),
    );
  });
  expect(api.get).toHaveBeenCalledWith("/api/v1/admin/stats");
  await waitFor(() => {
    expect(api.get).toHaveBeenCalledWith("/api/v1/admin/logs/updates", {
      params: { afterEventId: 1 },
    });
  });
  expect(screen.queryByText("private message text")).not.toBeInTheDocument();
});

test("merges incremental audit events without repeating the view request", async () => {
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data:
          path === "/api/v1/admin/users"
            ? []
            : path === "/api/v1/admin/stats"
              ? { totalUsers: 1, onlineUsers: 1, eventsLast24h: 2 }
              : path === "/api/v1/admin/logs/updates"
                ? {
                    items: [
                      {
                        eventId: 2,
                        eventType: "auth.login.succeeded",
                        actorUserId: 9,
                        occurredAt: "2026-01-30T12:01:00.000Z",
                      },
                    ],
                  }
                : {
                    items: [
                      {
                        eventId: 1,
                        eventType: "message.sent",
                        actorUserId: 7,
                        occurredAt: "2026-01-30T12:00:00.000Z",
                      },
                    ],
                    total: 1,
                  },
      },
    }),
  );
  renderDashboard();
  fireEvent.click(screen.getByRole("button", { name: "Audit log" }));

  const auditList = await screen.findByRole("list", {
    name: "Lịch sử audit",
  });
  expect(
    await within(auditList).findByRole("heading", {
      name: "Đăng nhập thành công",
    }),
  ).toBeInTheDocument();
  expect(screen.getByText("2 sự kiện trong hệ thống")).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith("/api/v1/admin/logs/updates", {
    params: { afterEventId: 1 },
  });
  expect(
    api.get.mock.calls.filter(([path]) => path === "/api/v1/admin/logs"),
  ).toHaveLength(1);
});

test("event filter and pagination update audit log query parameters", async () => {
  api.get.mockImplementation((path) =>
    Promise.resolve({
      data: {
        data:
          path === "/api/v1/admin/users"
            ? []
            : {
                items: [],
                total: 26,
              },
      },
    }),
  );
  renderDashboard();

  fireEvent.click(screen.getByRole("button", { name: "Audit log" }));
  await waitFor(() => {
    expect(api.get).toHaveBeenCalledWith(
      "/api/v1/admin/logs",
      expect.objectContaining({
        params: expect.objectContaining({ page: 1, pageSize: 25 }),
      }),
    );
  });
  fireEvent.change(screen.getByLabelText("Lọc theo sự kiện"), {
    target: { value: "message.sent" },
  });
  await waitFor(() => {
    expect(api.get).toHaveBeenCalledWith(
      "/api/v1/admin/logs",
      expect.objectContaining({
        params: expect.objectContaining({
          page: 1,
          pageSize: 25,
          eventType: "message.sent",
        }),
      }),
    );
  });
  expect(api.get).toHaveBeenCalledWith(
    "/api/v1/admin/logs",
    expect.objectContaining({
      params: expect.objectContaining({ recordView: false }),
    }),
  );

  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Tiếp" })).toBeEnabled();
  });
  fireEvent.click(screen.getByRole("button", { name: "Tiếp" }));
  await waitFor(() => {
    expect(api.get).toHaveBeenCalledWith(
      "/api/v1/admin/logs",
      expect.objectContaining({
        params: expect.objectContaining({
          page: 2,
          pageSize: 25,
          eventType: "message.sent",
        }),
      }),
    );
  });
});
